import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Power } from 'lucide-react';
import type { CurriculumCode } from '@shared/types.ts';
import { DataTable, type ColumnDef } from '../DataTable.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  AcademicsField,
  AcademicsIconButton,
  AcademicsModalFooter,
  AcademicsModalShell,
  curriculumTextClass,
  type AcademicsWorkspaceData,
} from './academicsShared.tsx';

interface CurriculumRow {
  code: CurriculumCode;
  name: string;
  description: string;
  isEnabled: boolean;
  gradesCount: number;
  subjectsCount: number;
  enabledCampusesCount: number;
  isBuiltIn: boolean;
}

const DEFAULT_CURRICULUM_META: Record<string, { name: string; description: string }> = {
  CBE: {
    name: 'Kenyan CBE (Competency-Based Education)',
    description:
      'Supports PP1–PP2, Lower & Upper Primary, Junior Secondary (Grades 7–9), Senior School pathways, and KICD-aligned learning areas.',
  },
  IGCSE: {
    name: 'Cambridge IGCSE',
    description:
      'Supports international Year groups, syllabus reference codes (e.g., 0580, 0625, 0478), core/extended tracks, and electives.',
  },
};

export function AcademicCurriculaSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const {
    selectedSchoolId,
    overview,
    campuses,
    isStandalone,
    canManage,
    isInitialLoading,
    isRefreshing,
    loadAcademics,
  } = data;

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    description: '',
    isEnabled: true,
  });

  const isCampusCurriculumEnabled = (campusId: string, code: CurriculumCode) =>
    overview.campusCurricula.some(
      (c) => c.campusId === campusId && c.curriculumCode.toUpperCase() === code.toUpperCase() && c.isEnabled
    );

  const curriculumRows = useMemo<CurriculumRow[]>(() => {
    const byCode = new Map<string, CurriculumRow>();

    const upsertBase = (code: string, name?: string, description?: string | null, isEnabled = false) => {
      const norm = code.trim().toUpperCase();
      const defaults = DEFAULT_CURRICULUM_META[norm];
      const gradesCount = overview.gradeLevels.filter(
        (g) => g.curriculumCode.toUpperCase() === norm
      ).length;
      const subjectsCount = overview.subjects.filter(
        (s) => s.curriculumCode.toUpperCase() === norm
      ).length;
      const enabledCampusesCount = campuses.filter((campus) =>
        overview.campusCurricula.some(
          (cc) => cc.campusId === campus.id && cc.curriculumCode.toUpperCase() === norm && cc.isEnabled
        )
      ).length;
      byCode.set(norm, {
        code: norm,
        name: name?.trim() || defaults?.name || norm,
        description: description?.trim() || defaults?.description || '',
        isEnabled,
        gradesCount,
        subjectsCount,
        enabledCampusesCount,
        isBuiltIn: norm === 'CBE' || norm === 'IGCSE',
      });
    };

    upsertBase('CBE');
    upsertBase('IGCSE');
    for (const sc of overview.schoolCurricula) {
      upsertBase(sc.curriculumCode, sc.name, sc.description, sc.isEnabled);
    }

    return Array.from(byCode.values()).sort((a, b) => {
      if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? -1 : 1;
      return a.code.localeCompare(b.code);
    });
  }, [overview.schoolCurricula, overview.gradeLevels, overview.subjects, overview.campusCurricula, campuses]);

  const handleToggleCurriculum = async (
    code: CurriculumCode,
    isEnabled: boolean,
    campusId?: string
  ) => {
    if (!selectedSchoolId) return;
    try {
      await apiFetch(`/schools/${selectedSchoolId}/curricula`, {
        method: 'POST',
        body: JSON.stringify({
          curriculumCode: code,
          isEnabled,
          ...(campusId ? { campusId } : {}),
        }),
      });
      await loadAcademics();
      notify(
        'success',
        `${code} ${isEnabled ? 'enabled' : 'disabled'}${campusId ? ' for campus' : ' for school'}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update curriculum.');
    }
  };

  const openCreateModal = () => {
    setForm({ code: '', name: '', description: '', isEnabled: true });
    setModalMode('create');
  };

  const openEditModal = (row: CurriculumRow) => {
    setForm({
      code: row.code,
      name: row.name,
      description: row.description,
      isEnabled: row.isEnabled,
    });
    setModalMode('edit');
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    const normCode = form.code.trim().toUpperCase();
    if (!normCode) {
      notify('error', 'Curriculum code is required.');
      return;
    }
    setSubmitting(true);
    try {
      if (modalMode === 'edit') {
        await apiFetch(
          `/schools/${selectedSchoolId}/curricula/${encodeURIComponent(normCode)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name: form.name.trim(),
              description: form.description.trim() || null,
              isEnabled: form.isEnabled,
            }),
          }
        );
        notify('success', `Curriculum "${normCode}" updated.`);
      } else {
        await apiFetch(`/schools/${selectedSchoolId}/curricula`, {
          method: 'POST',
          body: JSON.stringify({
            curriculumCode: normCode,
            name: form.name.trim(),
            description: form.description.trim() || null,
            isEnabled: form.isEnabled,
          }),
        });
        notify('success', `Curriculum "${normCode}" added.`);
      }
      setModalMode(null);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save curriculum.');
    } finally {
      setSubmitting(false);
    }
  };

  const columns = useMemo<ColumnDef<CurriculumRow>[]>(() => {
    const cols: ColumnDef<CurriculumRow>[] = [
      {
        key: 'code',
        header: 'Code',
        sortable: true,
        sortValue: (row) => row.code,
        render: (row) => (
          <span
            className={`font-mono text-xs font-semibold whitespace-nowrap ${curriculumTextClass(row.code)}`}
          >
            {row.code}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Curriculum',
        sortable: true,
        sortValue: (row) => row.name.toLowerCase(),
        render: (row) => (
          <div className="min-w-[220px] max-w-md">
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
            {row.description && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                {row.description}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'gradesCount',
        header: 'Grades',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.gradesCount,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {row.gradesCount}
          </span>
        ),
      },
      {
        key: 'subjectsCount',
        header: 'Subjects',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.subjectsCount,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {row.subjectsCount}
          </span>
        ),
      },
    ];

    if (!isStandalone && campuses.length > 0) {
      cols.push({
        key: 'campuses',
        header: 'Campuses',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.enabledCampusesCount,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
            {row.enabledCampusesCount} / {campuses.length}
          </span>
        ),
      });
    }

    cols.push(
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => (row.isEnabled ? 'Enabled' : 'Disabled'),
        render: (row) => (
          <span
            className={`text-xs font-medium ${
              row.isEnabled
                ? 'text-[#228B22] dark:text-[#4ade80]'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {row.isEnabled ? 'Enabled' : 'Disabled'}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) =>
          canManage ? (
            <div className="inline-flex items-center justify-end gap-1.5">
              <AcademicsIconButton
                label={`Edit ${row.code}`}
                onClick={() => openEditModal(row)}
              >
                <Pencil className="w-3.5 h-3.5" />
              </AcademicsIconButton>
              <AcademicsIconButton
                label={row.isEnabled ? `Disable ${row.code}` : `Enable ${row.code}`}
                tone={row.isEnabled ? 'danger' : 'primary'}
                onClick={() => void handleToggleCurriculum(row.code, !row.isEnabled)}
              >
                <Power className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            </div>
          ) : null,
      }
    );

    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStandalone, campuses.length, canManage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage Kenyan CBE, Cambridge IGCSE, or custom curriculum tracks offered across your school and campuses.
        </p>
        {canManage && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add curriculum</span>
          </button>
        )}
      </div>

      <DataTable
        columns={columns}
        rows={curriculumRows}
        rowKey={(r) => r.code}
        countLabel="curricula"
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search curriculum code, name, or description…"
        emptyTitle="No curricula configured"
        emptyDescription="Add a curriculum track to organize grades, classes, and subjects."
      />

      {!isStandalone && campuses.length > 0 && (
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Campus Availability Matrix
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Toggle which branches offer each curriculum track.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-2.5">Campus</th>
                  {curriculumRows.map((curr) => (
                    <th key={curr.code} className="px-4 py-2.5 text-center font-mono">
                      <span className={curriculumTextClass(curr.code)}>{curr.code}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {campuses.map((campus) => (
                  <tr key={campus.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/20">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        {campus.name}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {campus.code}
                      </p>
                    </td>
                    {curriculumRows.map((curr) => {
                      const on = isCampusCurriculumEnabled(campus.id, curr.code);
                      return (
                        <td key={curr.code} className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${curr.code} enabled at ${campus.name}`}
                            checked={on}
                            disabled={!canManage}
                            onChange={(e) =>
                              void handleToggleCurriculum(curr.code, e.target.checked, campus.id)
                            }
                            className={
                              curr.code === 'IGCSE' ? 'accent-[#FF6347]' : 'accent-[#228B22]'
                            }
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {modalMode && (
        <AcademicsModalShell
          title={modalMode === 'edit' ? `Edit Curriculum · ${form.code}` : 'Add Curriculum'}
          onClose={() => setModalMode(null)}
        >
          <form onSubmit={handleSubmitModal} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Code" required htmlFor="acad-curr-code">
                <input
                  id="acad-curr-code"
                  type="text"
                  required
                  aria-required="true"
                  maxLength={20}
                  disabled={modalMode === 'edit'}
                  placeholder="IB"
                  value={form.code}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <div className="sm:col-span-2">
                <AcademicsField label="Name" required htmlFor="acad-curr-name">
                  <input
                    id="acad-curr-name"
                    type="text"
                    required
                    aria-required="true"
                    maxLength={80}
                    placeholder="e.g., International Baccalaureate"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </AcademicsField>
              </div>
            </div>
            <AcademicsField label="Description" optional htmlFor="acad-curr-desc">
              <textarea
                id="acad-curr-desc"
                rows={3}
                maxLength={300}
                placeholder="Brief summary of levels, exams, or standards covered by this track."
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) => setForm((f) => ({ ...f, isEnabled: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Enable this curriculum for the school
            </label>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel={modalMode === 'edit' ? 'Save changes' : 'Add curriculum'}
              onCancel={() => setModalMode(null)}
            />
          </form>
        </AcademicsModalShell>
      )}
    </div>
  );
}
