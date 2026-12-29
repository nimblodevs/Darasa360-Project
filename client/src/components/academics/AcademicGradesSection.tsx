import React, { useMemo, useState } from 'react';
import { GraduationCap, ListPlus, Pencil, Plus, Power } from 'lucide-react';
import type { GradeLevelRecord, SubjectCurriculumScope } from '@shared/types.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../DataTable.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { useRouter } from '../../lib/router.tsx';
import {
  AcademicsField,
  AcademicsIconButton,
  AcademicsModalFooter,
  AcademicsModalShell,
  curriculumTextClass,
  statusTextClass,
  type AcademicsWorkspaceData,
} from './academicsShared.tsx';
import { BulkGradesModal } from './BulkGradesModal.tsx';

type GradeRow = GradeLevelRecord & {
  classCount: number;
};

export function AcademicGradesSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const { navigate } = useRouter();
  const {
    selectedSchoolId,
    overview,
    canManage,
    isInitialLoading,
    isRefreshing,
    loadAcademics,
  } = data;

  const [curriculumFilter, setCurriculumFilter] = useState<'ALL' | SubjectCurriculumScope>('ALL');
  const [gradeModalOpen, setGradeModalOpen] = useState(false);
  const [editingGrade, setEditingGrade] = useState<GradeLevelRecord | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    grade: GradeLevelRecord;
    nextStatus: 'ACTIVE' | 'INACTIVE';
  } | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [gradeForm, setGradeForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    sequenceOrder: overview.gradeLevels.length + 1,
  });
  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    sequenceOrder: 1,
    status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
  });

  const curriculumOptions = useMemo(() => {
    const codes = new Set<string>(['CBE', 'IGCSE', 'SHARED']);
    for (const c of overview.schoolCurricula) {
      codes.add(c.curriculumCode);
    }
    return Array.from(codes);
  }, [overview.schoolCurricula]);

  const openAddGradeModal = () => {
    setGradeForm({
      name: '',
      code: '',
      curriculumCode: curriculumFilter === 'ALL' ? 'CBE' : curriculumFilter,
      sequenceOrder: overview.gradeLevels.length + 1,
    });
    setGradeModalOpen(true);
  };

  const openEditGradeModal = (grade: GradeLevelRecord) => {
    setEditForm({
      name: grade.name,
      code: grade.code,
      curriculumCode: grade.curriculumCode,
      sequenceOrder: grade.sequenceOrder,
      status: grade.status ?? 'ACTIVE',
    });
    setEditingGrade(grade);
  };

  const handleUpdateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGrade) return;
    setSubmitting(true);
    try {
      await apiFetch(`/grades/${editingGrade.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          code: editForm.code.trim().toUpperCase(),
          curriculumCode: editForm.curriculumCode,
          sequenceOrder: editForm.sequenceOrder,
          status: editForm.status,
        }),
      });
      setEditingGrade(null);
      await loadAcademics();
      notify('success', `Grade level "${editForm.name.trim()}" updated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update grade level.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmGradeStatus = async () => {
    if (!statusTarget) return;
    const { grade, nextStatus } = statusTarget;
    setTogglingStatus(true);
    try {
      await apiFetch(`/grades/${grade.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAcademics();
      notify(
        'success',
        nextStatus === 'INACTIVE'
          ? `Grade level "${grade.name}" set to inactive.`
          : `Grade level "${grade.name}" reactivated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update grade level status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/grades`, {
        method: 'POST',
        body: JSON.stringify(gradeForm),
      });
      setGradeModalOpen(false);
      setGradeForm({
        name: '',
        code: '',
        curriculumCode: 'CBE',
        sequenceOrder: overview.gradeLevels.length + 2,
      });
      await loadAcademics();
      notify('success', `Grade level "${gradeForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create grade level.');
    } finally {
      setSubmitting(false);
    }
  };

  const classCountByGrade = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of overview.classes) {
      map.set(c.gradeLevelId, (map.get(c.gradeLevelId) ?? 0) + 1);
    }
    return map;
  }, [overview.classes]);

  const gradeRows = useMemo<GradeRow[]>(() => {
    const list = overview.gradeLevels.map((g) => ({
      ...g,
      classCount: classCountByGrade.get(g.id) ?? 0,
    }));
    const filtered =
      curriculumFilter === 'ALL'
        ? list
        : list.filter((g) => g.curriculumCode === curriculumFilter);
    return filtered.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  }, [overview.gradeLevels, classCountByGrade, curriculumFilter]);

  const gradeColumns = useMemo<ColumnDef<GradeRow>[]>(
    () => [
      {
        key: 'sequenceOrder',
        header: 'Order',
        sortable: true,
        sortValue: (row) => row.sequenceOrder,
        className: 'w-16',
        headerClassName: 'w-16',
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {row.sequenceOrder}
          </span>
        ),
      },
      {
        key: 'code',
        header: 'Code',
        sortable: true,
        sortValue: (row) => row.code.toLowerCase(),
        render: (row) => (
          <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
            {row.code}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Grade Level',
        sortable: true,
        sortValue: (row) => row.name.toLowerCase(),
        render: (row) => (
          <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {row.name}
          </span>
        ),
      },
      {
        key: 'curriculumCode',
        header: 'Curriculum',
        sortable: true,
        sortValue: (row) => row.curriculumCode,
        render: (row) => (
          <span className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
            {row.curriculumCode}
          </span>
        ),
      },
      {
        key: 'classCount',
        header: 'Classes',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.classCount,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {row.classCount}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status ?? 'ACTIVE',
        render: (row) => {
          const st = row.status ?? 'ACTIVE';
          return (
            <span className={`text-xs ${statusTextClass(st)}`}>
              {st === 'ACTIVE' ? 'Active' : 'Inactive'}
            </span>
          );
        },
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) => {
          const st = row.status ?? 'ACTIVE';
          return (
            <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
              {canManage && (
                <>
                  <AcademicsIconButton
                    label={`Edit ${row.name}`}
                    onClick={() => openEditGradeModal(row)}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </AcademicsIconButton>
                  <AcademicsIconButton
                    label={
                      st === 'ACTIVE'
                        ? `Deactivate ${row.name}`
                        : `Reactivate ${row.name}`
                    }
                    tone={st === 'ACTIVE' ? 'danger' : 'primary'}
                    onClick={() =>
                      setStatusTarget({
                        grade: row,
                        nextStatus: st === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                      })
                    }
                  >
                    <Power className="w-3.5 h-3.5" />
                  </AcademicsIconButton>
                </>
              )}
              <AcademicsIconButton
                label={`View classes for ${row.name}`}
                tone="primary"
                onClick={() => navigate(`/app/academics/classes?grade=${encodeURIComponent(row.id)}`)}
              >
                <GraduationCap className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            </div>
          );
        },
      },
    ],
    [canManage, navigate]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Define grade levels and their progression order across Kenyan CBE, Cambridge IGCSE, and shared tracks.
        </p>
        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>Bulk add</span>
            </button>
            <button
              type="button"
              onClick={openAddGradeModal}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add grade level</span>
            </button>
          </div>
        )}
      </div>

      <DataTable
        columns={gradeColumns}
        rows={gradeRows}
        rowKey={(r) => r.id}
        countLabel="grades"
        totalUnfilteredCount={overview.gradeLevels.length}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search grade name, code, or curriculum…"
        toolbar={
          <select
            aria-label="Filter grade levels by curriculum"
            value={curriculumFilter}
            onChange={(e) =>
              setCurriculumFilter(e.target.value as 'ALL' | SubjectCurriculumScope)
            }
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All curricula</option>
            {curriculumOptions.map((code) => (
              <option key={code} value={code}>
                {code === 'SHARED' ? 'Shared' : code}
              </option>
            ))}
          </select>
        }
        emptyTitle="No grade levels configured"
        emptyDescription="Add a grade level before creating classes."
      />

      {gradeModalOpen && (
        <AcademicsModalShell title="Add Grade Level" onClose={() => setGradeModalOpen(false)}>
          <form onSubmit={handleCreateGrade} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Grade Name" required htmlFor="acad-grade-name">
                <input
                  id="acad-grade-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="e.g., Grade 8 or Year 10"
                  value={gradeForm.name}
                  onChange={(e) => setGradeForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Code" required htmlFor="acad-grade-code">
                <input
                  id="acad-grade-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="GR8"
                  value={gradeForm.code}
                  onChange={(e) =>
                    setGradeForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Curriculum" required htmlFor="acad-grade-curriculum">
                <select
                  id="acad-grade-curriculum"
                  required
                  aria-required="true"
                  value={gradeForm.curriculumCode}
                  onChange={(e) =>
                    setGradeForm((f) => ({
                      ...f,
                      curriculumCode: e.target.value as SubjectCurriculumScope,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {curriculumOptions.map((code) => (
                    <option key={code} value={code}>
                      {code === 'SHARED' ? 'Shared' : code}
                    </option>
                  ))}
                </select>
              </AcademicsField>
              <AcademicsField label="Order" required htmlFor="acad-grade-order">
                <input
                  id="acad-grade-order"
                  type="number"
                  min={1}
                  required
                  aria-required="true"
                  value={gradeForm.sequenceOrder}
                  onChange={(e) =>
                    setGradeForm((f) => ({ ...f, sequenceOrder: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Create grade"
              onCancel={() => setGradeModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {editingGrade && (
        <AcademicsModalShell
          title={`Edit Grade Level · ${editingGrade.code}`}
          onClose={() => setEditingGrade(null)}
        >
          <form onSubmit={handleUpdateGrade} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Grade Name" required htmlFor="edit-acad-grade-name">
                <input
                  id="edit-acad-grade-name"
                  type="text"
                  required
                  aria-required="true"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Code" required htmlFor="edit-acad-grade-code">
                <input
                  id="edit-acad-grade-code"
                  type="text"
                  required
                  aria-required="true"
                  value={editForm.code}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Curriculum" required htmlFor="edit-acad-grade-curriculum">
                <select
                  id="edit-acad-grade-curriculum"
                  required
                  aria-required="true"
                  value={editForm.curriculumCode}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      curriculumCode: e.target.value as SubjectCurriculumScope,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {curriculumOptions.map((code) => (
                    <option key={code} value={code}>
                      {code === 'SHARED' ? 'Shared' : code}
                    </option>
                  ))}
                </select>
              </AcademicsField>
              <AcademicsField label="Order" required htmlFor="edit-acad-grade-order">
                <input
                  id="edit-acad-grade-order"
                  type="number"
                  min={1}
                  required
                  aria-required="true"
                  value={editForm.sequenceOrder}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, sequenceOrder: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Status" required htmlFor="edit-acad-grade-status">
                <select
                  id="edit-acad-grade-status"
                  required
                  aria-required="true"
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      status: e.target.value as 'ACTIVE' | 'INACTIVE',
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </AcademicsField>
            </div>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Save changes"
              onCancel={() => setEditingGrade(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {bulkModalOpen && selectedSchoolId && (
        <BulkGradesModal
          schoolId={selectedSchoolId}
          existingGrades={overview.gradeLevels}
          defaultCurriculum={curriculumFilter === 'ALL' ? 'CBE' : curriculumFilter}
          onClose={() => setBulkModalOpen(false)}
          onSaved={loadAcademics}
        />
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Deactivate "${statusTarget.grade.name}"`
            : `Reactivate "${statusTarget?.grade.name ?? ''}"`
        }
        description={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Mark "${statusTarget.grade.name}" (${statusTarget.grade.code}) as inactive? Linked classes and historical records will be preserved.`
            : `Reactivate "${statusTarget?.grade.name ?? ''}" (${statusTarget?.grade.code ?? ''}) so it can be used for active classes and enrollments?`
        }
        confirmLabel={statusTarget?.nextStatus === 'INACTIVE' ? 'Deactivate' : 'Reactivate'}
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmGradeStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
