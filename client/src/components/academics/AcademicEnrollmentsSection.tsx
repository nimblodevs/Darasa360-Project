import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Pencil, Power } from 'lucide-react';
import type { EnrollmentStatus, StudentEnrollmentRecord } from '@shared/types.ts';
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

export function AcademicEnrollmentsSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const {
    selectedSchoolId,
    overview,
    students,
    currentYear,
    isStandalone,
    canManage,
    isInitialLoading,
    isRefreshing,
    loadAcademics,
  } = data;

  const [enrollmentStatusFilter, setEnrollmentStatusFilter] = useState<'ALL' | EnrollmentStatus>(
    'ALL'
  );
  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [editingEnrollment, setEditingEnrollment] = useState<StudentEnrollmentRecord | null>(
    null
  );
  const [editNotes, setEditNotes] = useState('');
  const [transitionTarget, setTransitionTarget] = useState<StudentEnrollmentRecord | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<StudentEnrollmentRecord | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [placeForm, setPlaceForm] = useState({
    studentId: '',
    academicYearId: '',
    classId: '',
    notes: '',
  });
  const [transitionForm, setTransitionForm] = useState({
    status: 'PROMOTED' as Exclude<EnrollmentStatus, 'ENROLLED'>,
    targetClassId: '',
    targetAcademicYearId: '',
    notes: '',
  });

  const filteredEnrollments = useMemo(
    () =>
      enrollmentStatusFilter === 'ALL'
        ? overview.enrollments
        : overview.enrollments.filter((e) => e.status === enrollmentStatusFilter),
    [overview.enrollments, enrollmentStatusFilter]
  );

  const handlePlaceStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/enrollments`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: placeForm.studentId,
          academicYearId: placeForm.academicYearId,
          classId: placeForm.classId,
          notes: placeForm.notes || null,
        }),
      });
      setPlaceModalOpen(false);
      setPlaceForm({ studentId: '', academicYearId: currentYear?.id ?? '', classId: '', notes: '' });
      await loadAcademics();
      notify('success', 'Student placed in class.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to place student.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransitionEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transitionTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/enrollments/${transitionTarget.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          status: transitionForm.status,
          ...(transitionForm.targetClassId ? { targetClassId: transitionForm.targetClassId } : {}),
          ...(transitionForm.targetAcademicYearId
            ? { targetAcademicYearId: transitionForm.targetAcademicYearId }
            : {}),
          notes: transitionForm.notes || null,
        }),
      });
      setTransitionTarget(null);
      await loadAcademics();
      notify('success', `Enrollment marked as ${transitionForm.status.toLowerCase()}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to transition enrollment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEnrollment) return;
    setSubmitting(true);
    try {
      await apiFetch(`/enrollments/${editingEnrollment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          notes: editNotes.trim() || null,
        }),
      });
      setEditingEnrollment(null);
      await loadAcademics();
      notify('success', 'Placement notes updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update placement notes.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeactivateEnrollment = async (reason?: string) => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      await apiFetch(`/enrollments/${deactivateTarget.id}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'WITHDRAWN',
          notes: reason?.trim() || deactivateTarget.notes || 'Deactivated from enrollments table.',
        }),
      });
      await loadAcademics();
      notify('success', `Enrollment for "${deactivateTarget.studentName}" deactivated.`);
      setDeactivateTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to deactivate enrollment.');
    } finally {
      setDeactivating(false);
    }
  };

  const enrollmentColumns = useMemo<ColumnDef<StudentEnrollmentRecord>[]>(() => {
    const cols: ColumnDef<StudentEnrollmentRecord>[] = [
      {
        key: 'student',
        header: 'Learner',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.studentName}</p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {row.admissionNumber}
            </p>
          </div>
        ),
      },
      {
        key: 'class',
        header: 'Class',
        render: (row) => (
          <div>
            <p className="text-slate-900 dark:text-slate-100">{row.className ?? '—'}</p>
            <p className={`text-xs ${curriculumTextClass(row.curriculumCode)}`}>
              {row.curriculumCode ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'year',
        header: 'Academic Year',
        render: (row) => <span className="text-xs">{row.academicYearName ?? '—'}</span>,
      },
    ];
    if (!isStandalone) {
      cols.push({
        key: 'campus',
        header: 'Campus',
        render: (row) => row.campusName ?? '—',
      });
    }
    cols.push(
      {
        key: 'status',
        header: 'Status',
        render: (row) => (
          <span className={`text-xs ${statusTextClass(row.status)}`}>{row.status}</span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) =>
          canManage ? (
            <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
              <AcademicsIconButton
                label={`Edit notes for ${row.studentName}`}
                onClick={() => {
                  setEditNotes(row.notes ?? '');
                  setEditingEnrollment(row);
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
              </AcademicsIconButton>
              {row.status === 'ENROLLED' && row.endedAt === null && (
                <AcademicsIconButton
                  label={`Promote or move ${row.studentName}`}
                  tone="primary"
                  onClick={() => {
                    setTransitionTarget(row);
                    setTransitionForm({
                      status: 'PROMOTED',
                      targetClassId:
                        overview.classes.find(
                          (c) => c.campusId === row.campusId && c.id !== row.classId
                        )?.id ?? '',
                      targetAcademicYearId: row.academicYearId,
                      notes: '',
                    });
                  }}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                </AcademicsIconButton>
              )}
              <AcademicsIconButton
                label={
                  row.status === 'ENROLLED' && row.endedAt === null
                    ? `Deactivate enrollment for ${row.studentName}`
                    : `Enrollment already ended (${row.status.toLowerCase()})`
                }
                tone="danger"
                disabled={!(row.status === 'ENROLLED' && row.endedAt === null)}
                onClick={() => setDeactivateTarget(row)}
              >
                <Power className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            </div>
          ) : null,
      }
    );
    return cols;
  }, [isStandalone, canManage, overview.classes]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Place learners into classes by academic year and record promotions, transfers, or graduations with full history.
        </p>
        {canManage && (
          <button
            type="button"
            disabled={students.length === 0 || overview.classes.length === 0 || !currentYear}
            onClick={() => {
              setPlaceForm({
                studentId: students[0]?.id ?? '',
                academicYearId: currentYear?.id ?? '',
                classId: overview.classes[0]?.id ?? '',
                notes: '',
              });
              setPlaceModalOpen(true);
            }}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            Place student
          </button>
        )}
      </div>

      <DataTable
        columns={enrollmentColumns}
        rows={filteredEnrollments}
        rowKey={(r) => r.id}
        countLabel="enrollments"
        totalUnfilteredCount={overview.enrollments.length}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search student, class, academic year…"
        toolbar={
          <select
            aria-label="Filter enrollments by status"
            value={enrollmentStatusFilter}
            onChange={(e) =>
              setEnrollmentStatusFilter(e.target.value as 'ALL' | EnrollmentStatus)
            }
            className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All statuses</option>
            <option value="ENROLLED">Enrolled</option>
            <option value="PROMOTED">Promoted</option>
            <option value="TRANSFERRED">Transferred</option>
            <option value="GRADUATED">Graduated</option>
            <option value="WITHDRAWN">Withdrawn</option>
          </select>
        }
        emptyTitle="No student placements yet"
        emptyDescription="Enroll learners in Students and place them into classes for the active academic year."
      />

      {placeModalOpen && (
        <AcademicsModalShell title="Place Student in Class" onClose={() => setPlaceModalOpen(false)}>
          <form onSubmit={handlePlaceStudent} className="space-y-4">
            <AcademicsField label="Learner" required htmlFor="acad-place-student">
              <select
                id="acad-place-student"
                required
                aria-required="true"
                value={placeForm.studentId}
                onChange={(e) => setPlaceForm((f) => ({ ...f, studentId: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.firstName} {st.lastName} ({st.admissionNumber})
                  </option>
                ))}
              </select>
            </AcademicsField>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Academic Year" required htmlFor="acad-place-year">
                <select
                  id="acad-place-year"
                  required
                  aria-required="true"
                  value={placeForm.academicYearId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, academicYearId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.academicYears
                    .filter((y) => y.status !== 'CLOSED')
                    .map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                </select>
              </AcademicsField>
              <AcademicsField label="Class" required htmlFor="acad-place-class">
                <select
                  id="acad-place-class"
                  required
                  aria-required="true"
                  value={placeForm.classId}
                  onChange={(e) => setPlaceForm((f) => ({ ...f, classId: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {overview.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {!isStandalone && c.campusName ? `(${c.campusName})` : ''}
                    </option>
                  ))}
                </select>
              </AcademicsField>
            </div>
            <AcademicsField label="Notes" optional htmlFor="acad-place-notes">
              <input
                id="acad-place-notes"
                type="text"
                value={placeForm.notes}
                onChange={(e) => setPlaceForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Place learner"
              onCancel={() => setPlaceModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {transitionTarget && (
        <AcademicsModalShell
          title={`Update Placement · ${transitionTarget.studentName}`}
          onClose={() => setTransitionTarget(null)}
        >
          <form onSubmit={handleTransitionEnrollment} className="space-y-4">
            <AcademicsField label="Action" required htmlFor="acad-transition-action">
              <select
                id="acad-transition-action"
                required
                aria-required="true"
                value={transitionForm.status}
                onChange={(e) =>
                  setTransitionForm((f) => ({
                    ...f,
                    status: e.target.value as Exclude<EnrollmentStatus, 'ENROLLED'>,
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                <option value="PROMOTED">Promote to another class</option>
                <option value="TRANSFERRED">Transfer to another class/campus</option>
                <option value="GRADUATED">Mark as graduated</option>
                <option value="WITHDRAWN">Mark as withdrawn</option>
              </select>
            </AcademicsField>
            {(transitionForm.status === 'PROMOTED' || transitionForm.status === 'TRANSFERRED') && (
              <div className="grid grid-cols-2 gap-3">
                <AcademicsField label="Target Year" required htmlFor="acad-transition-year">
                  <select
                    id="acad-transition-year"
                    required
                    aria-required="true"
                    value={transitionForm.targetAcademicYearId}
                    onChange={(e) =>
                      setTransitionForm((f) => ({ ...f, targetAcademicYearId: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    {overview.academicYears
                      .filter((y) => y.status !== 'CLOSED')
                      .map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                  </select>
                </AcademicsField>
                <AcademicsField label="Target Class" optional htmlFor="acad-transition-class">
                  <select
                    id="acad-transition-class"
                    value={transitionForm.targetClassId}
                    onChange={(e) =>
                      setTransitionForm((f) => ({ ...f, targetClassId: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <option value="">Leave unplaced</option>
                    {overview.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {!isStandalone && c.campusName ? `(${c.campusName})` : ''}
                      </option>
                    ))}
                  </select>
                </AcademicsField>
              </div>
            )}
            <AcademicsField label="Notes" optional htmlFor="acad-transition-notes">
              <input
                id="acad-transition-notes"
                type="text"
                value={transitionForm.notes}
                onChange={(e) => setTransitionForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Confirm update"
              onCancel={() => setTransitionTarget(null)}
            />
          </form>
        </AcademicsModalShell>
      )}
      {editingEnrollment && (
        <AcademicsModalShell
          title={`Edit Placement Notes · ${editingEnrollment.studentName}`}
          onClose={() => setEditingEnrollment(null)}
        >
          <form onSubmit={handleUpdateNotes} className="space-y-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
              <p>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {editingEnrollment.className ?? '—'}
                </span>{' '}
                · {editingEnrollment.academicYearName ?? '—'}
              </p>
              <p className="font-mono text-[11px]">
                {editingEnrollment.admissionNumber} · {editingEnrollment.status}
              </p>
            </div>
            <AcademicsField label="Notes" optional htmlFor="edit-acad-enrollment-notes">
              <textarea
                id="edit-acad-enrollment-notes"
                rows={3}
                maxLength={500}
                placeholder="Add placement, transfer, or stream notes…"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </AcademicsField>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Save notes"
              onCancel={() => setEditingEnrollment(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title={`Deactivate enrollment · ${deactivateTarget?.studentName ?? ''}`}
        description={
          deactivateTarget
            ? `Mark ${deactivateTarget.studentName}'s placement in "${deactivateTarget.className ?? 'class'}" (${deactivateTarget.academicYearName ?? ''}) as withdrawn? Full enrollment history is preserved.`
            : ''
        }
        confirmLabel="Deactivate"
        destructive
        showReason
        reasonRequired={false}
        reasonLabel="Reason"
        reasonPlaceholder="Optional note explaining why this placement is being deactivated…"
        busy={deactivating}
        onConfirm={(reason) => void handleConfirmDeactivateEnrollment(reason)}
        onCancel={() => setDeactivateTarget(null)}
      />
    </div>
  );
}
