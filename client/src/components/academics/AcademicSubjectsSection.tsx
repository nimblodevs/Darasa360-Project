import React, { useMemo, useState } from 'react';
import { ListPlus, Pencil, Plus, Power } from 'lucide-react';
import type { SubjectCurriculumScope, SubjectRecord } from '@shared/types.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../DataTable.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  AcademicsField,
  AcademicsIconButton,
  AcademicsModalFooter,
  AcademicsModalShell,
  curriculumTextClass,
  statusTextClass,
  type AcademicsWorkspaceData,
} from './academicsShared.tsx';
import { BulkSubjectsModal } from './BulkSubjectsModal.tsx';

export function AcademicSubjectsSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const {
    selectedSchoolId,
    overview,
    canManage,
    isInitialLoading,
    isRefreshing,
    loadAcademics,
  } = data;

  const [subjectTrackFilter, setSubjectTrackFilter] = useState<'ALL' | SubjectCurriculumScope>(
    'ALL'
  );
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectRecord | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    subject: SubjectRecord;
    nextStatus: SubjectRecord['status'];
  } | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [subjectForm, setSubjectForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    syllabusRef: '',
    isElective: false,
  });
  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    curriculumCode: 'CBE' as SubjectCurriculumScope,
    syllabusRef: '',
    isElective: false,
    status: 'ACTIVE' as SubjectRecord['status'],
  });

  const curriculumOptions = useMemo(() => {
    const codes = new Set<string>(['CBE', 'IGCSE', 'SHARED']);
    for (const c of overview.schoolCurricula) {
      codes.add(c.curriculumCode);
    }
    return Array.from(codes);
  }, [overview.schoolCurricula]);

  const filteredSubjects = useMemo(
    () =>
      subjectTrackFilter === 'ALL'
        ? overview.subjects
        : overview.subjects.filter((s) => s.curriculumCode === subjectTrackFilter),
    [overview.subjects, subjectTrackFilter]
  );

  const openAddSubjectModal = () => {
    setSubjectForm({
      name: '',
      code: '',
      curriculumCode: subjectTrackFilter === 'ALL' ? 'CBE' : subjectTrackFilter,
      syllabusRef: '',
      isElective: false,
    });
    setSubjectModalOpen(true);
  };

  const openEditSubjectModal = (subject: SubjectRecord) => {
    setEditForm({
      name: subject.name,
      code: subject.code,
      curriculumCode: subject.curriculumCode,
      syllabusRef: subject.syllabusRef ?? '',
      isElective: subject.isElective,
      status: subject.status,
    });
    setEditingSubject(subject);
  };

  const handleUpdateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubject) return;
    setSubmitting(true);
    try {
      await apiFetch(`/subjects/${editingSubject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editForm.name.trim(),
          code: editForm.code.trim().toUpperCase(),
          curriculumCode: editForm.curriculumCode,
          syllabusRef: editForm.syllabusRef.trim() || null,
          isElective: editForm.isElective,
          status: editForm.status,
        }),
      });
      setEditingSubject(null);
      await loadAcademics();
      notify('success', `Subject "${editForm.name.trim()}" updated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update subject.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSubjectStatus = async () => {
    if (!statusTarget) return;
    const { subject, nextStatus } = statusTarget;
    setTogglingStatus(true);
    try {
      await apiFetch(`/subjects/${subject.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAcademics();
      notify(
        'success',
        nextStatus === 'INACTIVE'
          ? `Subject "${subject.name}" set to inactive.`
          : `Subject "${subject.name}" reactivated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update subject status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/subjects`, {
        method: 'POST',
        body: JSON.stringify({
          name: subjectForm.name,
          code: subjectForm.code,
          curriculumCode: subjectForm.curriculumCode,
          syllabusRef: subjectForm.syllabusRef || null,
          isElective: subjectForm.isElective,
        }),
      });
      setSubjectModalOpen(false);
      setSubjectForm({
        name: '',
        code: '',
        curriculumCode: 'CBE',
        syllabusRef: '',
        isElective: false,
      });
      await loadAcademics();
      notify('success', `Subject "${subjectForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setSubmitting(false);
    }
  };

  const subjectColumns = useMemo<ColumnDef<SubjectRecord>[]>(() => {
    const cols: ColumnDef<SubjectRecord>[] = [
      {
        key: 'name',
        header: 'Subject',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.name}</p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.code}</p>
          </div>
        ),
      },
      {
        key: 'curriculum',
        header: 'Curriculum',
        render: (row) => (
          <span className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
            {row.curriculumCode}
          </span>
        ),
      },
      {
        key: 'syllabus',
        header: 'Syllabus Ref',
        render: (row) => (
          <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
            {row.syllabusRef ?? '—'}
          </span>
        ),
      },
      {
        key: 'type',
        header: 'Type',
        render: (row) => (
          <span className="text-xs text-slate-600 dark:text-slate-400">
            {row.isElective ? 'Elective' : 'Core'}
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
      },
    ];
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
              onClick={() => openEditSubjectModal(row)}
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
                  subject: row,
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
  }, [canManage]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Manage Kenyan CBE learning areas and Cambridge IGCSE syllabus codes side by side.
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
              onClick={openAddSubjectModal}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add subject</span>
            </button>
          </div>
        )}
      </div>

      <DataTable
        columns={subjectColumns}
        rows={filteredSubjects}
        rowKey={(r) => r.id}
        countLabel="subjects"
        totalUnfilteredCount={overview.subjects.length}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search subject name, code, syllabus…"
        toolbar={
          <select
            aria-label="Filter subjects by curriculum"
            value={subjectTrackFilter}
            onChange={(e) =>
              setSubjectTrackFilter(e.target.value as 'ALL' | SubjectCurriculumScope)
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
        emptyTitle="No subjects match this view"
        emptyDescription="Add subjects for CBE, IGCSE, or shared tracks."
      />

      {subjectModalOpen && (
        <AcademicsModalShell title="Add Subject" onClose={() => setSubjectModalOpen(false)}>
          <form onSubmit={handleCreateSubject} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Subject Name" required htmlFor="acad-subject-name">
                <input
                  id="acad-subject-name"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="IGCSE Chemistry"
                  value={subjectForm.name}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Code" required htmlFor="acad-subject-code">
                <input
                  id="acad-subject-code"
                  type="text"
                  required
                  aria-required="true"
                  placeholder="IG-0620"
                  value={subjectForm.code}
                  onChange={(e) =>
                    setSubjectForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Curriculum" required htmlFor="acad-subject-curriculum">
                <select
                  id="acad-subject-curriculum"
                  required
                  aria-required="true"
                  value={subjectForm.curriculumCode}
                  onChange={(e) =>
                    setSubjectForm((f) => ({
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
              <AcademicsField label="Syllabus Ref" optional htmlFor="acad-subject-syllabus">
                <input
                  id="acad-subject-syllabus"
                  type="text"
                  placeholder="0620 / KICD Core"
                  value={subjectForm.syllabusRef}
                  onChange={(e) => setSubjectForm((f) => ({ ...f, syllabusRef: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={subjectForm.isElective}
                onChange={(e) => setSubjectForm((f) => ({ ...f, isElective: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Mark as elective subject
            </label>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Create subject"
              onCancel={() => setSubjectModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {editingSubject && (
        <AcademicsModalShell
          title={`Edit Subject · ${editingSubject.code}`}
          onClose={() => setEditingSubject(null)}
        >
          <form onSubmit={handleUpdateSubject} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Subject Name" required htmlFor="edit-acad-subject-name">
                <input
                  id="edit-acad-subject-name"
                  type="text"
                  required
                  aria-required="true"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Code" required htmlFor="edit-acad-subject-code">
                <input
                  id="edit-acad-subject-code"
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
              <AcademicsField label="Curriculum" required htmlFor="edit-acad-subject-curriculum">
                <select
                  id="edit-acad-subject-curriculum"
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
              <AcademicsField label="Syllabus Ref" optional htmlFor="edit-acad-subject-syllabus">
                <input
                  id="edit-acad-subject-syllabus"
                  type="text"
                  value={editForm.syllabusRef}
                  onChange={(e) => setEditForm((f) => ({ ...f, syllabusRef: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Status" required htmlFor="edit-acad-subject-status">
                <select
                  id="edit-acad-subject-status"
                  required
                  aria-required="true"
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      status: e.target.value as SubjectRecord['status'],
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </AcademicsField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={editForm.isElective}
                onChange={(e) => setEditForm((f) => ({ ...f, isElective: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Mark as elective subject
            </label>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Save changes"
              onCancel={() => setEditingSubject(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {bulkModalOpen && selectedSchoolId && (
        <BulkSubjectsModal
          schoolId={selectedSchoolId}
          existingSubjects={overview.subjects}
          defaultCurriculum={subjectTrackFilter === 'ALL' ? 'CBE' : subjectTrackFilter}
          onClose={() => setBulkModalOpen(false)}
          onSaved={loadAcademics}
        />
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Deactivate "${statusTarget.subject.name}"`
            : `Reactivate "${statusTarget?.subject.name ?? ''}"`
        }
        description={
          statusTarget?.nextStatus === 'INACTIVE'
            ? `Mark "${statusTarget.subject.name}" (${statusTarget.subject.code}) as inactive? Historical grades and assignments are preserved.`
            : `Reactivate "${statusTarget?.subject.name ?? ''}" (${statusTarget?.subject.code ?? ''}) so it is available again?`
        }
        confirmLabel={statusTarget?.nextStatus === 'INACTIVE' ? 'Deactivate' : 'Reactivate'}
        destructive={statusTarget?.nextStatus === 'INACTIVE'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmSubjectStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
