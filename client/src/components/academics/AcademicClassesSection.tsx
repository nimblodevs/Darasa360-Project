import React, { useMemo, useState } from 'react';
import { ListPlus, Pencil, Plus, Power, Split } from 'lucide-react';
import type { ClassRecord } from '@shared/types.ts';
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
import { BulkClassesModal } from './BulkClassesModal.tsx';

export function AcademicClassesSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const { navigate } = useRouter();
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

  const [gradeFilter, setGradeFilter] = useState<'ALL' | string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('grade') || 'ALL';
    } catch {
      return 'ALL';
    }
  });
  const [streamFilter, setStreamFilter] = useState<'ALL' | 'UNASSIGNED' | string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('stream') || 'ALL';
    } catch {
      return 'ALL';
    }
  });
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassRecord | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    cls: ClassRecord;
    nextStatus: ClassRecord['status'];
  } | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [classForm, setClassForm] = useState({
    gradeLevelId: overview.gradeLevels[0]?.id ?? '',
    campusId: campuses[0]?.id ?? '',
    name: '',
    streamName: '',
    code: '',
    capacity: 30,
  });
  const [editForm, setEditForm] = useState({
    gradeLevelId: '',
    campusId: '',
    name: '',
    streamName: '',
    code: '',
    capacity: '' as string,
    status: 'ACTIVE' as ClassRecord['status'],
  });

  const openAddClassModal = () => {
    const preferredGrade =
      gradeFilter !== 'ALL' && overview.gradeLevels.some((g) => g.id === gradeFilter)
        ? gradeFilter
        : (overview.gradeLevels[0]?.id ?? '');
    const preferredStream =
      streamFilter !== 'ALL' && streamFilter !== 'UNASSIGNED' ? streamFilter : '';
    setClassForm({
      gradeLevelId: preferredGrade,
      campusId: campuses[0]?.id ?? '',
      name: '',
      streamName: preferredStream,
      code: '',
      capacity: 30,
    });
    setClassModalOpen(true);
  };

  const openEditClassModal = (cls: ClassRecord) => {
    setEditForm({
      gradeLevelId: cls.gradeLevelId,
      campusId: cls.campusId,
      name: cls.name,
      streamName: cls.streamName ?? '',
      code: cls.code,
      capacity: cls.capacity ? String(cls.capacity) : '',
      status: cls.status,
    });
    setEditingClass(cls);
  };

  const handleUpdateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClass) return;
    setSubmitting(true);
    try {
      await apiFetch(`/classes/${editingClass.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          gradeLevelId: editForm.gradeLevelId,
          ...(!isStandalone && editForm.campusId ? { campusId: editForm.campusId } : {}),
          name: editForm.name.trim(),
          streamName: editForm.streamName.trim() || null,
          code: editForm.code.trim().toUpperCase(),
          capacity: editForm.capacity ? Number(editForm.capacity) : null,
          status: editForm.status,
        }),
      });
      setEditingClass(null);
      await loadAcademics();
      notify('success', `Class "${editForm.name.trim()}" updated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update class.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmClassStatus = async () => {
    if (!statusTarget) return;
    const { cls, nextStatus } = statusTarget;
    setTogglingStatus(true);
    try {
      await apiFetch(`/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAcademics();
      notify(
        'success',
        nextStatus === 'INACTIVE'
          ? `Class "${cls.name}" set to inactive.`
          : `Class "${cls.name}" reactivated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update class status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/classes`, {
        method: 'POST',
        body: JSON.stringify({
          gradeLevelId: classForm.gradeLevelId,
          ...(!isStandalone && classForm.campusId ? { campusId: classForm.campusId } : {}),
          name: classForm.name,
          streamName: classForm.streamName || null,
          code: classForm.code,
          capacity: classForm.capacity ? Number(classForm.capacity) : null,
        }),
      });
      setClassModalOpen(false);
      setClassForm({
        gradeLevelId: overview.gradeLevels[0]?.id ?? '',
        campusId: campuses[0]?.id ?? '',
        name: '',
        streamName: '',
        code: '',
        capacity: 30,
      });
      await loadAcademics();
      notify('success', `Class "${classForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create class.');
    } finally {
      setSubmitting(false);
    }
  };

  const streamOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const cls of overview.classes) {
      const trimmed = cls.streamName?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, trimmed);
    }
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [overview.classes]);

  const hasUnassignedStream = useMemo(
    () => overview.classes.some((cls) => !cls.streamName?.trim()),
    [overview.classes]
  );

  const effectiveGradeFilter =
    gradeFilter !== 'ALL' && !overview.gradeLevels.some((g) => g.id === gradeFilter)
      ? 'ALL'
      : gradeFilter;

  const effectiveStreamFilter = useMemo(() => {
    if (streamFilter === 'ALL') return 'ALL';
    if (streamFilter === 'UNASSIGNED') return hasUnassignedStream ? 'UNASSIGNED' : 'ALL';
    const match = streamOptions.find(
      (opt) => opt.toLowerCase() === streamFilter.trim().toLowerCase()
    );
    return match ?? 'ALL';
  }, [streamFilter, streamOptions, hasUnassignedStream]);

  const filteredClasses = useMemo(
    () =>
      overview.classes.filter((c) => {
        if (effectiveGradeFilter !== 'ALL' && c.gradeLevelId !== effectiveGradeFilter) {
          return false;
        }
        if (effectiveStreamFilter === 'UNASSIGNED') {
          return !c.streamName?.trim();
        }
        if (effectiveStreamFilter !== 'ALL') {
          return (c.streamName?.trim().toLowerCase() ?? '') === effectiveStreamFilter.toLowerCase();
        }
        return true;
      }),
    [overview.classes, effectiveGradeFilter, effectiveStreamFilter]
  );

  const classColumns = useMemo<ColumnDef<ClassRecord>[]>(() => {
    const cols: ColumnDef<ClassRecord>[] = [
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
        header: 'Class Name',
        sortable: true,
        sortValue: (row) => row.name.toLowerCase(),
        render: (row) => (
          <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {row.name}
          </span>
        ),
      },
      {
        key: 'stream',
        header: 'Stream',
        sortable: true,
        sortValue: (row) => (row.streamName ?? '').toLowerCase(),
        render: (row) =>
          row.streamName?.trim() ? (
            <button
              type="button"
              onClick={() => navigate(`/app/academics/streams?stream=${encodeURIComponent(row.streamName!.trim())}`)}
              className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
            >
              {row.streamName.trim()}
            </button>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">Unassigned</span>
          ),
      },
      {
        key: 'grade',
        header: 'Grade Level',
        sortable: true,
        sortValue: (row) => (row.gradeLevelName ?? '').toLowerCase(),
        render: (row) => row.gradeLevelName ?? '—',
      },
      {
        key: 'curriculum',
        header: 'Track',
        sortable: true,
        sortValue: (row) => row.curriculumCode ?? 'SHARED',
        render: (row) => (
          <span className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
            {row.curriculumCode ?? 'SHARED'}
          </span>
        ),
      },
    ];
    if (!isStandalone) {
      cols.push({
        key: 'campus',
        header: 'Campus',
        sortable: true,
        sortValue: (row) => (row.campusName ?? '').toLowerCase(),
        render: (row) => row.campusName ?? '—',
      });
    }
    cols.push(
      {
        key: 'capacity',
        header: 'Occupancy',
        align: 'right',
        sortable: true,
        sortValue: (row) => row.studentCount ?? 0,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums">
            {row.studentCount ?? 0}
            {row.capacity ? ` / ${row.capacity}` : ''}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) => (
          <span className={`text-xs ${statusTextClass(row.status)}`}>
            {row.status === 'ACTIVE' ? 'Active' : 'Inactive'}
          </span>
        ),
      }
    );
    if (canManage) {
      cols.push({
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) => (
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            <AcademicsIconButton
              label={`Edit ${row.name}`}
              onClick={() => openEditClassModal(row)}
            >
              <Pencil className="w-3.5 h-3.5" />
            </AcademicsIconButton>
            <AcademicsIconButton
              label={
                row.status === 'ACTIVE'
                  ? `Deactivate ${row.name}`
                  : `Reactivate ${row.name}`
              }
              tone={row.status === 'ACTIVE' ? 'danger' : 'primary'}
              onClick={() =>
                setStatusTarget({
                  cls: row,
                  nextStatus: row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                })
              }
            >
              <Power className="w-3.5 h-3.5" />
            </AcademicsIconButton>
          </div>
        ),
      });
    }
    return cols;
  }, [isStandalone, canManage, navigate]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage classes, room capacities, and campus assignments linked to your grade levels.
        </p>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/app/academics/streams')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Split className="w-3.5 h-3.5" />
            <span>Manage streams</span>
          </button>
          {canManage && (
            <>
              {overview.gradeLevels.length === 0 && (
                <button
                  type="button"
                  onClick={() => navigate('/app/academics/grades')}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Go to Grade Levels
                </button>
              )}
              <button
                type="button"
                disabled={overview.gradeLevels.length === 0}
                onClick={() => setBulkModalOpen(true)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>Bulk add</span>
              </button>
              <button
                type="button"
                disabled={overview.gradeLevels.length === 0}
                onClick={openAddClassModal}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add class</span>
              </button>
            </>
          )}
        </div>
      </div>

      <DataTable
        columns={classColumns}
        rows={filteredClasses}
        rowKey={(r) => r.id}
        countLabel="classes"
        totalUnfilteredCount={overview.classes.length}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search class name, grade, stream, code…"
        toolbar={
          overview.gradeLevels.length > 0 || streamOptions.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {overview.gradeLevels.length > 0 && (
                <select
                  aria-label="Filter classes by grade level"
                  value={effectiveGradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All grade levels</option>
                  {overview.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.curriculumCode})
                    </option>
                  ))}
                </select>
              )}
              {(streamOptions.length > 0 || hasUnassignedStream) && (
                <select
                  aria-label="Filter classes by stream"
                  value={effectiveStreamFilter}
                  onChange={(e) => setStreamFilter(e.target.value)}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All streams</option>
                  {streamOptions.map((stream) => (
                    <option key={stream} value={stream}>
                      {stream}
                    </option>
                  ))}
                  {hasUnassignedStream && <option value="UNASSIGNED">Unassigned</option>}
                </select>
              )}
            </div>
          ) : undefined
        }
        emptyTitle="No classes yet"
        emptyDescription={
          overview.gradeLevels.length === 0
            ? 'Create a grade level first, then add classes.'
            : 'Add classes, or load the sample CBE & IGCSE academic setup.'
        }
      />

      {classModalOpen && (
        <AcademicsModalShell title="Add Class" onClose={() => setClassModalOpen(false)}>
          <form onSubmit={handleCreateClass} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Grade Level" required htmlFor="acad-class-grade">
                <select
                  id="acad-class-grade"
                  required
                  aria-required="true"
                  value={classForm.gradeLevelId}
                  onChange={(e) => setClassForm((f) => ({ ...f, gradeLevelId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.curriculumCode})
                    </option>
                  ))}
                </select>
              </AcademicsField>
              {!isStandalone && (
                <AcademicsField label="Campus" required htmlFor="acad-class-campus">
                  <select
                    id="acad-class-campus"
                    required
                    aria-required="true"
                    value={classForm.campusId}
                    onChange={(e) => setClassForm((f) => ({ ...f, campusId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </AcademicsField>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Class Name" required htmlFor="acad-class-name">
                <input
                  id="acad-class-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="Grade 8 East"
                  value={classForm.name}
                  onChange={(e) => setClassForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <StreamSelectField
                id="acad-class-stream"
                value={classForm.streamName}
                options={streamOptions}
                onChange={(streamName) => setClassForm((f) => ({ ...f, streamName }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Class Code" required htmlFor="acad-class-code">
                <input
                  id="acad-class-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="GR8-E"
                  value={classForm.code}
                  onChange={(e) =>
                    setClassForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Capacity" optional htmlFor="acad-class-capacity">
                <input
                  id="acad-class-capacity"
                  type="number"
                  min={1}
                  max={500}
                  value={classForm.capacity}
                  onChange={(e) =>
                    setClassForm((f) => ({ ...f, capacity: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Create class"
              onCancel={() => setClassModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {editingClass && (
        <AcademicsModalShell
          title={`Edit Class · ${editingClass.code}`}
          onClose={() => setEditingClass(null)}
        >
          <form onSubmit={handleUpdateClass} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Grade Level" required htmlFor="edit-acad-class-grade">
                <select
                  id="edit-acad-class-grade"
                  required
                  aria-required="true"
                  value={editForm.gradeLevelId}
                  onChange={(e) => setEditForm((f) => ({ ...f, gradeLevelId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.gradeLevels.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.curriculumCode})
                    </option>
                  ))}
                </select>
              </AcademicsField>
              {!isStandalone && (
                <AcademicsField label="Campus" required htmlFor="edit-acad-class-campus">
                  <select
                    id="edit-acad-class-campus"
                    required
                    aria-required="true"
                    value={editForm.campusId}
                    onChange={(e) => setEditForm((f) => ({ ...f, campusId: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </AcademicsField>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Class Name" required htmlFor="edit-acad-class-name">
                <input
                  id="edit-acad-class-name"
                  type="text"
                  required
                  aria-required="true"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <StreamSelectField
                id="edit-acad-class-stream"
                value={editForm.streamName}
                options={streamOptions}
                onChange={(streamName) => setEditForm((f) => ({ ...f, streamName }))}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Class Code" required htmlFor="edit-acad-class-code">
                <input
                  id="edit-acad-class-code"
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
              <AcademicsField label="Capacity" optional htmlFor="edit-acad-class-capacity">
                <input
                  id="edit-acad-class-capacity"
                  type="number"
                  min={1}
                  max={500}
                  value={editForm.capacity}
                  onChange={(e) => setEditForm((f) => ({ ...f, capacity: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Status" required htmlFor="edit-acad-class-status">
                <select
                  id="edit-acad-class-status"
                  required
                  aria-required="true"
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, status: e.target.value as ClassRecord['status'] }))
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
              onCancel={() => setEditingClass(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {bulkModalOpen && selectedSchoolId && (
        <BulkClassesModal
          schoolId={selectedSchoolId}
          gradeLevels={overview.gradeLevels}
          campuses={campuses}
          existingClasses={overview.classes}
          isStandalone={isStandalone}
          initialGradeId={effectiveGradeFilter !== 'ALL' ? effectiveGradeFilter : undefined}
          onClose={() => setBulkModalOpen(false)}
          onSaved={loadAcademics}
        />
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Deactivate "${statusTarget.cls.name}"`
            : `Reactivate "${statusTarget?.cls.name ?? ''}"`
        }
        description={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Mark "${statusTarget.cls.name}" (${statusTarget.cls.code}) as inactive? Historical records and enrollments are preserved.`
            : `Reactivate "${statusTarget?.cls.name ?? ''}" (${statusTarget?.cls.code ?? ''}) so learners can be placed in it again?`
        }
        confirmLabel={statusTarget?.nextStatus === 'INACTIVE' ? 'Deactivate' : 'Reactivate'}
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmClassStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}

function StreamSelectField({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: string;
  options: string[];
  onChange: (next: string) => void;
}) {
  const matchedOption = options.find((opt) => opt.toLowerCase() === value.trim().toLowerCase());

  return (
    <AcademicsField label="Stream" optional htmlFor={id}>
      <select
        id={id}
        value={matchedOption ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
      >
        <option value="">No stream</option>
        {options.map((stream) => (
          <option key={stream} value={stream}>
            {stream}
          </option>
        ))}
      </select>
      {options.length === 0 && (
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          No streams saved yet. Create streams on the Streams page.
        </p>
      )}
    </AcademicsField>
  );
}
