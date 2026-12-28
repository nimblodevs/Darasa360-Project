import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BulkCreateResult, SubjectCurriculumScope, SubjectRecord } from '@shared/types.ts';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  AcademicsModalFooter,
  AcademicsModalShell,
} from './academicsShared.tsx';
import {
  formatBulkSummary,
  parseSubjectLines,
  sanitizeCodeToken,
  SUBJECT_PRESET_PACKS,
  type SubjectPresetPack,
} from './academicsPresets.ts';

interface SubjectDraftRow {
  rowId: string;
  name: string;
  code: string;
  curriculumCode: SubjectCurriculumScope;
  syllabusRef: string;
  isElective: boolean;
}

let subjectRowSeq = 0;
function nextSubjectRowId(): string {
  subjectRowSeq += 1;
  return `subject-draft-${subjectRowSeq}`;
}

export function BulkSubjectsModal({
  schoolId,
  existingSubjects,
  defaultCurriculum,
  onClose,
  onSaved,
}: {
  schoolId: string;
  existingSubjects: SubjectRecord[];
  defaultCurriculum: SubjectCurriculumScope;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [mode, setMode] = useState<'presets' | 'paste'>('presets');
  const [pasteText, setPasteText] = useState('');
  const [pasteCurriculum, setPasteCurriculum] = useState<SubjectCurriculumScope>(defaultCurriculum);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const existingCodes = useMemo(
    () => new Set(existingSubjects.map((s) => s.code.trim().toUpperCase())),
    [existingSubjects]
  );

  const [rows, setRows] = useState<SubjectDraftRow[]>([
    {
      rowId: nextSubjectRowId(),
      name: '',
      code: '',
      curriculumCode: defaultCurriculum,
      syllabusRef: '',
      isElective: false,
    },
  ]);

  const applyPreset = (pack: SubjectPresetPack) => {
    setRows((prev) => {
      const cleaned = prev.filter((r) => r.name.trim() !== '' || r.code.trim() !== '');
      const presentCodes = new Set(cleaned.map((r) => sanitizeCodeToken(r.code)));
      const additions: SubjectDraftRow[] = [];
      for (const item of pack.items) {
        const code = sanitizeCodeToken(item.code);
        if (presentCodes.has(code)) continue;
        presentCodes.add(code);
        additions.push({
          rowId: nextSubjectRowId(),
          ...item,
          code,
        });
      }
      if (additions.length === 0) {
        notify('success', `All subjects from "${pack.label}" are already in the list.`);
        return prev;
      }
      return [...cleaned, ...additions];
    });
  };

  const handleParsePaste = () => {
    const { items, warnings } = parseSubjectLines(pasteText, pasteCurriculum);
    setParseWarnings(warnings);
    if (items.length === 0) {
      notify('error', warnings[0] ?? 'No valid subject lines found to parse.');
      return;
    }
    setRows((prev) => {
      const cleaned = prev.filter((r) => r.name.trim() !== '' || r.code.trim() !== '');
      return [
        ...cleaned,
        ...items.map((item) => ({
          rowId: nextSubjectRowId(),
          ...item,
        })),
      ];
    });
    setPasteText('');
    setMode('presets');
    notify('success', `Added ${items.length} subject${items.length === 1 ? '' : 's'} to the table.`);
  };

  const addBlankRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: nextSubjectRowId(),
        name: '',
        code: '',
        curriculumCode: prev[prev.length - 1]?.curriculumCode ?? defaultCurriculum,
        syllabusRef: '',
        isElective: false,
      },
    ]);
  };

  const updateRow = (rowId: string, patch: Partial<SubjectDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => {
      const next = prev.filter((r) => r.rowId !== rowId);
      return next.length > 0
        ? next
        : [
            {
              rowId: nextSubjectRowId(),
              name: '',
              code: '',
              curriculumCode: defaultCurriculum,
              syllabusRef: '',
              isElective: false,
            },
          ];
    });
  };

  const statusByRowId = useMemo(() => {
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
          syllabusRef: r.syllabusRef.trim() || null,
          isElective: r.isElective,
        }))
        .filter((r) => r.name.length >= 2 && r.code.length > 0),
    [rows]
  );

  const existingCount = useMemo(
    () => rows.filter((r) => statusByRowId.get(r.rowId) === 'exists').length,
    [rows, statusByRowId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (validItems.length === 0) {
      notify('error', 'Add at least one subject with a name and code.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<BulkCreateResult<SubjectRecord>>(
        `/schools/${schoolId}/subjects/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ items: validItems }),
        }
      );
      const { tone, message } = formatBulkSummary(result, 'subject', 'subjects');
      await onSaved();
      notify(tone, message);
      if (result.summary.failed === 0) {
        onClose();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to bulk-create subjects.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AcademicsModalShell title="Bulk Add Subjects" size="xl" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/50">
            <button
              type="button"
              onClick={() => setMode('presets')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'presets'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Presets & Rows
            </button>
            <button
              type="button"
              onClick={() => setMode('paste')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'paste'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Paste / CSV
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              setRows([
                {
                  rowId: nextSubjectRowId(),
                  name: '',
                  code: '',
                  curriculumCode: defaultCurriculum,
                  syllabusRef: '',
                  isElective: false,
                },
              ])
            }
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            Clear list
          </button>
        </div>

        {mode === 'presets' ? (
          <div className="flex flex-wrap gap-1.5">
            {SUBJECT_PRESET_PACKS.map((pack) => (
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
        ) : (
          <div className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-lg p-4 bg-slate-50/50 dark:bg-slate-950/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Paste comma- or tab-separated lines:{' '}
                <span className="font-mono text-[11px]">
                  Name, Code, Curriculum, Syllabus Ref, Elective
                </span>
              </p>
              <select
                aria-label="Default curriculum for pasted rows"
                value={pasteCurriculum}
                onChange={(e) => setPasteCurriculum(e.target.value as SubjectCurriculumScope)}
                className="h-8 px-2.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="CBE">Default: CBE</option>
                <option value="IGCSE">Default: IGCSE</option>
                <option value="SHARED">Default: Shared</option>
              </select>
            </div>
            <textarea
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`IGCSE Chemistry, IG-0620, IGCSE, 0620 Core/Ext, No\nIGCSE Economics, IG-0455, IGCSE, 0455, Yes\nMathematics, CBE-MATH, CBE, KICD Core, No`}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
            />
            {parseWarnings.length > 0 && (
              <div className="text-[11px] text-amber-700 dark:text-amber-400 space-y-0.5">
                {parseWarnings.slice(0, 4).map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleParsePaste}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#228B22]/40 text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/5"
              >
                Parse into table
              </button>
            </div>
          </div>
        )}

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Subject Name</th>
                  <th className="px-3 py-2 w-32">Code</th>
                  <th className="px-3 py-2 w-28">Curriculum</th>
                  <th className="px-3 py-2 w-40">Syllabus Ref</th>
                  <th className="px-3 py-2 w-20 text-center">Elective</th>
                  <th className="px-3 py-2 w-28">Check</th>
                  <th className="px-2 py-2 w-10" aria-label="Remove" />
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
                          type="text"
                          placeholder="e.g., IGCSE Chemistry"
                          aria-label="Subject name"
                          value={row.name}
                          onChange={(e) => updateRow(row.rowId, { name: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          placeholder="IG-0620"
                          aria-label="Subject code"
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
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          placeholder="0620 / KICD Core"
                          aria-label="Syllabus reference"
                          value={row.syllabusRef}
                          onChange={(e) => updateRow(row.rowId, { syllabusRef: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        <input
                          type="checkbox"
                          aria-label="Elective subject"
                          checked={row.isElective}
                          onChange={(e) => updateRow(row.rowId, { isElective: e.target.checked })}
                          className="accent-[#228B22]"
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
                        ) : row.name.trim().length >= 2 && row.code.trim() ? (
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
          submitLabel={`Save ${validItems.length} subject${validItems.length === 1 ? '' : 's'}`}
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}
