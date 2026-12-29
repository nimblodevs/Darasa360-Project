import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Power } from 'lucide-react';
import type {
  CampusRecord,
  CurriculumCode,
  GradingScaleBandRecord,
} from '@shared/types.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../DataTable.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { GradingScaleView } from './GradingScaleView.tsx';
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

interface CampusMatrixRow {
  campus: CampusRecord;
  enabledCount: number;
  totalTracks: number;
}

const DEFAULT_CURRICULUM_META: Record<string, { name: string; description: string }> = {
  CBE: {
    name: 'Kenyan CBE (Competency-Based Education)',
    description:
      'Supports PP1–PP2, Primary, Junior School (Grades 7–9), Senior School pathways, KICD learning areas, and KNEC 8-level bands (EE1–BE2).',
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

  // Grading scale state (defaults to official Kenya CBE 8-level view)
  const [scaleFilter, setScaleFilter] = useState<string>('CBE');
  const [bandModal, setBandModal] = useState<{
    mode: 'create' | 'edit';
    bandId?: string;
  } | null>(null);
  const [bandSubmitting, setBandSubmitting] = useState(false);
  const [bandForm, setBandForm] = useState({
    curriculumCode: 'CBE',
    grade: '',
    label: '',
    minPercentage: '0',
    maxPercentage: '100',
    points: '',
    remark: '',
    sequenceOrder: '1',
  });
  const [deleteTarget, setDeleteTarget] = useState<GradingScaleBandRecord | null>(null);
  const [deletingBand, setDeletingBand] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resettingScale, setResettingScale] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<CurriculumRow | null>(null);
  const [togglingCurriculum, setTogglingCurriculum] = useState(false);

  const isCampusCurriculumEnabled = (campusId: string, code: CurriculumCode) =>
    overview.campusCurricula.some(
      (c) =>
        c.campusId === campusId &&
        c.curriculumCode.toUpperCase() === code.toUpperCase() &&
        c.isEnabled
    );

  const curriculumRows = useMemo<CurriculumRow[]>(() => {
    const byCode = new Map<string, CurriculumRow>();

    const upsertBase = (
      code: string,
      name?: string,
      description?: string | null,
      isEnabled = false
    ) => {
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
          (cc) =>
            cc.campusId === campus.id &&
            cc.curriculumCode.toUpperCase() === norm &&
            cc.isEnabled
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
  }, [
    overview.schoolCurricula,
    overview.gradeLevels,
    overview.subjects,
    overview.campusCurricula,
    campuses,
  ]);

  const campusMatrixRows = useMemo<CampusMatrixRow[]>(() => {
    return campuses.map((campus) => {
      const enabledCount = curriculumRows.filter((curr) =>
        overview.campusCurricula.some(
          (cc) =>
            cc.campusId === campus.id &&
            cc.curriculumCode.toUpperCase() === curr.code.toUpperCase() &&
            cc.isEnabled
        )
      ).length;
      return {
        campus,
        enabledCount,
        totalTracks: curriculumRows.length,
      };
    });
  }, [campuses, curriculumRows, overview.campusCurricula]);

  const allGradingBands = useMemo<GradingScaleBandRecord[]>(() => {
    return overview.gradingScaleBands ?? [];
  }, [overview.gradingScaleBands]);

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

  const handleConfirmToggleCurriculum = async () => {
    if (!toggleTarget) return;
    setTogglingCurriculum(true);
    try {
      await handleToggleCurriculum(toggleTarget.code, !toggleTarget.isEnabled);
      setToggleTarget(null);
    } finally {
      setTogglingCurriculum(false);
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

  const openCreateBandModal = () => {
    const defaultCurr = scaleFilter !== 'ALL' ? scaleFilter : (curriculumRows[0]?.code ?? 'CBE');
    const existingForCurr = allGradingBands.filter(
      (b) => b.curriculumCode.toUpperCase() === defaultCurr.toUpperCase()
    );
    const nextOrder =
      existingForCurr.length > 0
        ? Math.max(...existingForCurr.map((b) => b.sequenceOrder)) + 1
        : 1;
    setBandForm({
      curriculumCode: defaultCurr,
      grade: '',
      label: '',
      minPercentage: '0',
      maxPercentage: '100',
      points: '',
      remark: '',
      sequenceOrder: String(nextOrder),
    });
    setBandModal({ mode: 'create' });
  };

  const openEditBandModal = (band: GradingScaleBandRecord) => {
    setBandForm({
      curriculumCode: band.curriculumCode,
      grade: band.grade,
      label: band.label,
      minPercentage: String(band.minPercentage),
      maxPercentage: String(band.maxPercentage),
      points: band.points === null ? '' : String(band.points),
      remark: band.remark ?? '',
      sequenceOrder: String(band.sequenceOrder),
    });
    setBandModal({ mode: 'edit', bandId: band.id });
  };

  const handleSubmitBandModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !bandModal) return;
    const minPercentage = Number(bandForm.minPercentage);
    const maxPercentage = Number(bandForm.maxPercentage);
    if (Number.isNaN(minPercentage) || Number.isNaN(maxPercentage)) {
      notify('error', 'Enter valid minimum and maximum percentages.');
      return;
    }
    if (maxPercentage < minPercentage) {
      notify('error', 'Maximum percentage must be greater than or equal to minimum percentage.');
      return;
    }
    const parsedPoints = bandForm.points.trim() === '' ? null : Number(bandForm.points);
    if (parsedPoints !== null && (Number.isNaN(parsedPoints) || parsedPoints < 0)) {
      notify('error', 'Points must be zero or a positive number.');
      return;
    }
    const sequenceOrder = Math.max(1, Number.parseInt(bandForm.sequenceOrder, 10) || 1);

    setBandSubmitting(true);
    try {
      if (bandModal.mode === 'edit' && bandModal.bandId) {
        await apiFetch(`/grading-scales/${bandModal.bandId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            grade: bandForm.grade.trim(),
            label: bandForm.label.trim(),
            minPercentage,
            maxPercentage,
            points: parsedPoints,
            remark: bandForm.remark.trim() || null,
            sequenceOrder,
          }),
        });
        notify('success', `Grade band "${bandForm.grade.trim()}" updated.`);
      } else {
        await apiFetch(`/schools/${selectedSchoolId}/grading-scales`, {
          method: 'POST',
          body: JSON.stringify({
            curriculumCode: bandForm.curriculumCode.trim().toUpperCase(),
            grade: bandForm.grade.trim(),
            label: bandForm.label.trim(),
            minPercentage,
            maxPercentage,
            points: parsedPoints,
            remark: bandForm.remark.trim() || null,
            sequenceOrder,
          }),
        });
        notify('success', `Grade band "${bandForm.grade.trim()}" added.`);
      }
      setBandModal(null);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save grading band.');
    } finally {
      setBandSubmitting(false);
    }
  };

  const handleDeleteBand = async () => {
    if (!deleteTarget) return;
    setDeletingBand(true);
    try {
      await apiFetch(`/grading-scales/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Grade band "${deleteTarget.grade}" removed.`);
      setDeleteTarget(null);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove grading band.');
    } finally {
      setDeletingBand(false);
    }
  };

  const canResetFilter = scaleFilter === 'ALL' || scaleFilter === 'CBE' || scaleFilter === 'IGCSE';

  const handleResetDefaults = async () => {
    if (!selectedSchoolId) return;
    setResettingScale(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/grading-scales/reset`, {
        method: 'POST',
        body: JSON.stringify(scaleFilter !== 'ALL' ? { curriculumCode: scaleFilter } : {}),
      });
      notify(
        'success',
        scaleFilter !== 'ALL'
          ? `Restored default ${scaleFilter} grading scale.`
          : 'Restored default CBE & IGCSE grading scales.'
      );
      setResetConfirmOpen(false);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to restore default grading scale.');
    } finally {
      setResettingScale(false);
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
                label={row.isEnabled ? `Deactivate ${row.code}` : `Activate ${row.code}`}
                tone={row.isEnabled ? 'danger' : 'primary'}
                onClick={() => setToggleTarget(row)}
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

  const campusMatrixColumns = useMemo<ColumnDef<CampusMatrixRow>[]>(() => {
    const cols: ColumnDef<CampusMatrixRow>[] = [
      {
        key: 'campus',
        header: 'Campus',
        sticky: true,
        sortable: true,
        sortValue: (row) => row.campus.name.toLowerCase(),
        exportValue: (row) => `${row.campus.name} (${row.campus.code})`,
        render: (row) => (
          <div className="min-w-[180px]">
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.campus.name}</p>
            <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {row.campus.code}
            </p>
          </div>
        ),
      },
      ...curriculumRows.map<ColumnDef<CampusMatrixRow>>((curr) => ({
        key: `curr-${curr.code}`,
        header: <span className={`font-mono ${curriculumTextClass(curr.code)}`}>{curr.code}</span>,
        exportHeader: curr.code,
        align: 'center',
        sortable: true,
        sortValue: (row) => (isCampusCurriculumEnabled(row.campus.id, curr.code) ? 1 : 0),
        exportValue: (row) =>
          isCampusCurriculumEnabled(row.campus.id, curr.code) ? 'Enabled' : 'Disabled',
        render: (row) => {
          const on = isCampusCurriculumEnabled(row.campus.id, curr.code);
          return (
            <div className="inline-flex items-center justify-center gap-2">
              <input
                type="checkbox"
                aria-label={`${curr.code} enabled at ${row.campus.name}`}
                checked={on}
                disabled={!canManage}
                onChange={(e) =>
                  void handleToggleCurriculum(curr.code, e.target.checked, row.campus.id)
                }
                className={`h-4 w-4 rounded cursor-pointer disabled:cursor-not-allowed ${
                  curr.code === 'IGCSE' ? 'accent-[#FF6347]' : 'accent-[#228B22]'
                }`}
              />
              <span
                className={`text-[11px] font-medium ${
                  on
                    ? curr.code === 'IGCSE'
                      ? 'text-[#FF6347] dark:text-[#FF8A75]'
                      : 'text-[#228B22] dark:text-[#4ade80]'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {on ? 'On' : 'Off'}
              </span>
            </div>
          );
        },
      })),
      {
        key: 'enabledCount',
        header: 'Active Tracks',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.enabledCount,
        exportValue: (row) => `${row.enabledCount} / ${row.totalTracks}`,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
            {row.enabledCount} / {row.totalTracks}
          </span>
        ),
      },
    ];

    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curriculumRows, canManage, overview.campusCurricula]);

  const gradingFilterCodes = useMemo(() => {
    const codes = new Set<string>(curriculumRows.map((c) => c.code));
    for (const b of allGradingBands) {
      codes.add(b.curriculumCode.toUpperCase());
    }
    return Array.from(codes).sort();
  }, [curriculumRows, allGradingBands]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage Kenyan CBE, Cambridge IGCSE, or custom curriculum tracks, campus availability, and grading scales.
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
        title="Curricula"
        description="Curriculum frameworks configured at the school level."
        showCount
        columns={columns}
        rows={curriculumRows}
        rowKey={(r) => r.code}
        countLabel="curricula"
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search curriculum code, name, or description…"
        searchFilter={(row, q) =>
          row.code.toLowerCase().includes(q) ||
          row.name.toLowerCase().includes(q) ||
          row.description.toLowerCase().includes(q)
        }
        emptyTitle="No curricula configured"
        emptyDescription="Add a curriculum track to organize grades, classes, and subjects."
        showPagination={false}
      />

      <DataTable
        title="Campus Availability Matrix"
        description={
          isStandalone
            ? 'Curriculum availability assigned to this campus.'
            : 'Toggle which branches offer each curriculum track.'
        }
        showCount
        columns={campusMatrixColumns}
        rows={campusMatrixRows}
        rowKey={(r) => r.campus.id}
        countLabel="campuses"
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search campus name or code…"
        searchFilter={(row, q) =>
          row.campus.name.toLowerCase().includes(q) ||
          row.campus.code.toLowerCase().includes(q)
        }
        exportFilename="campus-availability-matrix"
        emptyTitle="No active campuses"
        emptyDescription="Add an active campus to manage curriculum availability per branch."
        showPagination={false}
      />

      <GradingScaleView
        bands={allGradingBands}
        curriculumCodes={gradingFilterCodes}
        activeFilter={scaleFilter}
        onFilterChange={setScaleFilter}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        canManage={canManage}
        canReset={canResetFilter}
        onRefresh={loadAcademics}
        onAdd={openCreateBandModal}
        onEdit={openEditBandModal}
        onDelete={setDeleteTarget}
        onReset={() => setResetConfirmOpen(true)}
      />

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

      {bandModal && (
        <AcademicsModalShell
          title={
            bandModal.mode === 'edit'
              ? `Edit Grade Band · ${bandForm.curriculumCode} ${bandForm.grade}`
              : 'Add Grade Band'
          }
          onClose={() => setBandModal(null)}
        >
          <form onSubmit={handleSubmitBandModal} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Curriculum" required htmlFor="acad-band-curr">
                <select
                  id="acad-band-curr"
                  required
                  disabled={bandModal.mode === 'edit'}
                  value={bandForm.curriculumCode}
                  onChange={(e) =>
                    setBandForm((f) => ({ ...f, curriculumCode: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:bg-slate-100 dark:disabled:bg-slate-800/60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {gradingFilterCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </AcademicsField>
              <AcademicsField label="Grade symbol" required htmlFor="acad-band-grade">
                <input
                  id="acad-band-grade"
                  type="text"
                  required
                  maxLength={12}
                  placeholder="e.g., EE1 or A*"
                  value={bandForm.grade}
                  onChange={(e) => setBandForm((f) => ({ ...f, grade: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Order" required htmlFor="acad-band-order">
                <input
                  id="acad-band-order"
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={bandForm.sequenceOrder}
                  onChange={(e) =>
                    setBandForm((f) => ({ ...f, sequenceOrder: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>

            <AcademicsField label="Descriptor label" required htmlFor="acad-band-label">
              <input
                id="acad-band-label"
                type="text"
                required
                maxLength={60}
                placeholder="e.g., Exceeds Expectations"
                value={bandForm.label}
                onChange={(e) => setBandForm((f) => ({ ...f, label: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Min %" required htmlFor="acad-band-min">
                <input
                  id="acad-band-min"
                  type="number"
                  step="any"
                  min={0}
                  max={100}
                  required
                  value={bandForm.minPercentage}
                  onChange={(e) =>
                    setBandForm((f) => ({ ...f, minPercentage: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Max %" required htmlFor="acad-band-max">
                <input
                  id="acad-band-max"
                  type="number"
                  step="any"
                  min={0}
                  max={100}
                  required
                  value={bandForm.maxPercentage}
                  onChange={(e) =>
                    setBandForm((f) => ({ ...f, maxPercentage: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Points" optional htmlFor="acad-band-points">
                <input
                  id="acad-band-points"
                  type="number"
                  step="any"
                  min={0}
                  max={100}
                  placeholder="e.g., 4"
                  value={bandForm.points}
                  onChange={(e) => setBandForm((f) => ({ ...f, points: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>

            <AcademicsField label="Remark" optional htmlFor="acad-band-remark">
              <textarea
                id="acad-band-remark"
                rows={2}
                maxLength={240}
                placeholder="Guidance or performance summary printed on report cards."
                value={bandForm.remark}
                onChange={(e) => setBandForm((f) => ({ ...f, remark: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>

            <AcademicsModalFooter
              submitting={bandSubmitting}
              submitLabel={bandModal.mode === 'edit' ? 'Save changes' : 'Add grade band'}
              onCancel={() => setBandModal(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete grade band"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.grade} — ${deleteTarget.label}" (${deleteTarget.curriculumCode}) from this school's grading scale?`
            : ''
        }
        confirmLabel="Delete band"
        destructive
        busy={deletingBand}
        onConfirm={() => void handleDeleteBand()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Restore default grading scale"
        description={
          scaleFilter !== 'ALL'
            ? `This will replace the current ${scaleFilter} grading scale bands with Darasa360° defaults.`
            : 'This will replace the current Kenya CBE (EE1–BE2) and Cambridge IGCSE (A*–U) grading scale bands with Darasa360° defaults.'
        }
        confirmLabel="Restore defaults"
        busy={resettingScale}
        onConfirm={() => void handleResetDefaults()}
        onCancel={() => setResetConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.isEnabled
            ? `Deactivate curriculum "${toggleTarget.code}"`
            : `Activate curriculum "${toggleTarget?.code ?? ''}"`
        }
        description={
          toggleTarget?.isEnabled
            ? `Deactivate "${toggleTarget.name}" (${toggleTarget.code}) for this school? Linked grades, subjects, and grading scales are preserved.`
            : `Activate "${toggleTarget?.name ?? ''}" (${toggleTarget?.code ?? ''}) for this school?`
        }
        confirmLabel={toggleTarget?.isEnabled ? 'Deactivate' : 'Activate'}
        destructive={Boolean(toggleTarget?.isEnabled)}
        busy={togglingCurriculum}
        onConfirm={() => void handleConfirmToggleCurriculum()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
