import React, { useMemo, useState } from 'react';
import { CalendarRange, CheckCircle2, Pencil, Plus, Power } from 'lucide-react';
import type { AcademicYearRecord, TermRecord } from '@shared/types.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { DataTable, type ColumnDef } from '../DataTable.tsx';
import { DatePicker } from '../DatePicker.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { useRouter } from '../../lib/router.tsx';
import {
  AcademicsField,
  AcademicsIconButton,
  AcademicsModalFooter,
  AcademicsModalShell,
  statusTextClass,
  type AcademicsWorkspaceData,
} from './academicsShared.tsx';

export function AcademicYearsSection({ data }: { data: AcademicsWorkspaceData }) {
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

  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [editingYear, setEditingYear] = useState<AcademicYearRecord | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    year: AcademicYearRecord;
    nextStatus: AcademicYearRecord['status'];
  } | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const currentCalendarYear = new Date().getFullYear();
  const [yearCodeTouched, setYearCodeTouched] = useState(false);
  const [yearForm, setYearForm] = useState({
    code: `AY-${currentCalendarYear}`,
    name: `${currentCalendarYear} Academic Year`,
    startDate: `${currentCalendarYear}-01-05`,
    endDate: `${currentCalendarYear}-11-27`,
    setCurrent: true,
  });
  const [editForm, setEditForm] = useState<{
    code: string;
    name: string;
    startDate: string;
    endDate: string;
    status: AcademicYearRecord['status'];
  }>({
    code: '',
    name: '',
    startDate: '',
    endDate: '',
    status: 'PLANNED',
  });

  const openNewYearModal = () => {
    setYearCodeTouched(false);
    setYearForm({
      code: `AY-${currentCalendarYear}`,
      name: `${currentCalendarYear} Academic Year`,
      startDate: `${currentCalendarYear}-01-05`,
      endDate: `${currentCalendarYear}-11-27`,
      setCurrent: true,
    });
    setYearModalOpen(true);
  };

  const openEditYearModal = (year: AcademicYearRecord) => {
    setEditForm({
      code: year.code,
      name: year.name,
      startDate: year.startDate,
      endDate: year.endDate,
      status: year.status,
    });
    setEditingYear(year);
  };

  const handleUpdateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingYear) return;
    setSubmitting(true);
    try {
      await apiFetch(`/academic-years/${editingYear.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: editForm.code.trim().toUpperCase(),
          name: editForm.name.trim(),
          startDate: editForm.startDate,
          endDate: editForm.endDate,
          status: editForm.status,
        }),
      });
      setEditingYear(null);
      await loadAcademics();
      notify('success', `Academic year "${editForm.name.trim()}" updated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update academic year.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      const normalizedCode = yearForm.code.trim().toUpperCase();
      await apiFetch(`/schools/${selectedSchoolId}/academic-years`, {
        method: 'POST',
        body: JSON.stringify({
          ...yearForm,
          code: normalizedCode || undefined,
        }),
      });
      setYearModalOpen(false);
      await loadAcademics();
      notify('success', `Academic year "${yearForm.name}" created.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create academic year.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateYear = async (year: AcademicYearRecord) => {
    try {
      await apiFetch(`/academic-years/${year.id}/activate`, { method: 'POST' });
      await loadAcademics();
      notify('success', `"${year.name}" is now the active academic year.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to activate academic year.');
    }
  };

  const handleConfirmYearStatus = async () => {
    if (!statusTarget) return;
    const { year, nextStatus } = statusTarget;
    setTogglingStatus(true);
    try {
      await apiFetch(`/academic-years/${year.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAcademics();
      notify(
        'success',
        nextStatus === 'CLOSED'
          ? `Academic year "${year.name}" deactivated.`
          : `Academic year "${year.name}" reactivated.`
      );
      setStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update academic year status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const termsByYearId = useMemo(() => {
    const map = new Map<string, TermRecord[]>();
    for (const t of overview.terms) {
      const list = map.get(t.academicYearId) ?? [];
      list.push(t);
      map.set(t.academicYearId, list);
    }
    return map;
  }, [overview.terms]);

  const yearColumns = useMemo<ColumnDef<AcademicYearRecord>[]>(
    () => [
      {
        key: 'code',
        header: 'Year Code',
        sortable: true,
        sortValue: (row) => row.code.toLowerCase(),
        render: (row) => (
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
            {row.code}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Academic Year',
        sortable: true,
        sortValue: (row) => row.name.toLowerCase(),
        render: (row) => (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="font-medium text-slate-900 dark:text-slate-100">{row.name}</span>
            {row.isCurrent && (
              <span className="text-[11px] font-medium text-[#228B22] dark:text-[#4ade80]">
                · Current
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'period',
        header: 'Dates',
        sortable: true,
        sortValue: (row) => row.startDate,
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {row.startDate} to {row.endDate}
          </span>
        ),
      },
      {
        key: 'terms',
        header: 'Terms',
        render: (row) => {
          const list = termsByYearId.get(row.id) ?? [];
          const activeTerm = list.find((t) => t.isCurrent);
          return (
            <div className="text-xs whitespace-nowrap">
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {list.length} term{list.length === 1 ? '' : 's'}
              </span>
              {activeTerm && (
                <span className="text-slate-500 dark:text-slate-400">
                  {' '}
                  · {activeTerm.name} active
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) => (
          <span className={`text-xs ${statusTextClass(row.status)}`}>{row.status}</span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) => (
          <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
            {canManage && (
              <AcademicsIconButton
                label={`Edit ${row.name}`}
                onClick={() => openEditYearModal(row)}
              >
                <Pencil className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            )}
            {canManage && !row.isCurrent && row.status !== 'CLOSED' && (
              <AcademicsIconButton
                label={`Set ${row.name} as current`}
                tone="primary"
                onClick={() => handleActivateYear(row)}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            )}
            {canManage && (
              <AcademicsIconButton
                label={
                  row.status === 'CLOSED'
                    ? `Reactivate ${row.name}`
                    : `Deactivate ${row.name}`
                }
                tone={row.status === 'CLOSED' ? 'primary' : 'danger'}
                onClick={() =>
                  setStatusTarget({
                    year: row,
                    nextStatus: row.status === 'CLOSED' ? 'ACTIVE' : 'CLOSED',
                  })
                }
              >
                <Power className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            )}
            <AcademicsIconButton
              label={`View terms for ${row.name}`}
              tone="primary"
              onClick={() => navigate(`/app/academics/terms?year=${encodeURIComponent(row.id)}`)}
            >
              <CalendarRange className="w-3.5 h-3.5" />
            </AcademicsIconButton>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [termsByYearId, canManage, navigate]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Only one academic year may be current at a time. Use row icons to edit a year, set it as current, or open its term calendar.
        </p>
        {canManage && (
          <button
            type="button"
            onClick={openNewYearModal}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New academic year</span>
          </button>
        )}
      </div>

      <DataTable
        columns={yearColumns}
        rows={overview.academicYears}
        rowKey={(r) => r.id}
        countLabel="academic years"
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search year code, name, or dates…"
        emptyTitle="No academic years configured"
        emptyDescription="Create your first academic year to start managing terms, classes, and student placements."
      />

      {yearModalOpen && (
        <AcademicsModalShell title="New Academic Year" onClose={() => setYearModalOpen(false)}>
          <form onSubmit={handleCreateYear} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Academic Year Code" htmlFor="acad-year-code">
                <input
                  id="acad-year-code"
                  type="text"
                  maxLength={24}
                  placeholder={`AY-${currentCalendarYear}`}
                  value={yearForm.code}
                  onChange={(e) => {
                    setYearCodeTouched(true);
                    setYearForm((f) => ({ ...f, code: e.target.value.toUpperCase() }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <div className="sm:col-span-2">
                <AcademicsField label="Name" required htmlFor="acad-year-name">
                  <input
                    id="acad-year-name"
                    type="text"
                    required
                    aria-required="true"
                    value={yearForm.name}
                    onChange={(e) => setYearForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </AcademicsField>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Start Date" required>
                <DatePicker
                  required
                  value={yearForm.startDate}
                  max={yearForm.endDate || undefined}
                  ariaLabel="Academic year start date"
                  onChange={(next) =>
                    setYearForm((f) => {
                      const match = /^(\d{4})/.exec(next);
                      const suggestedCode = !yearCodeTouched && match ? `AY-${match[1]}` : f.code;
                      return { ...f, startDate: next, code: suggestedCode };
                    })
                  }
                />
              </AcademicsField>
              <AcademicsField label="End Date" required>
                <DatePicker
                  required
                  value={yearForm.endDate}
                  min={yearForm.startDate || undefined}
                  ariaLabel="Academic year end date"
                  onChange={(next) => setYearForm((f) => ({ ...f, endDate: next }))}
                />
              </AcademicsField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={yearForm.setCurrent}
                onChange={(e) => setYearForm((f) => ({ ...f, setCurrent: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Set as current academic year
            </label>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Create year"
              onCancel={() => setYearModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {editingYear && (
        <AcademicsModalShell
          title={`Edit Academic Year · ${editingYear.code}`}
          onClose={() => setEditingYear(null)}
        >
          <form onSubmit={handleUpdateYear} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Academic Year Code" required htmlFor="edit-acad-year-code">
                <input
                  id="edit-acad-year-code"
                  type="text"
                  required
                  aria-required="true"
                  maxLength={24}
                  value={editForm.code}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <div className="sm:col-span-2">
                <AcademicsField label="Name" required htmlFor="edit-acad-year-name">
                  <input
                    id="edit-acad-year-name"
                    type="text"
                    required
                    aria-required="true"
                    value={editForm.name}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </AcademicsField>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Start Date" required>
                <DatePicker
                  required
                  value={editForm.startDate}
                  max={editForm.endDate || undefined}
                  ariaLabel="Edit academic year start date"
                  onChange={(next) => setEditForm((f) => ({ ...f, startDate: next }))}
                />
              </AcademicsField>
              <AcademicsField label="End Date" required>
                <DatePicker
                  required
                  value={editForm.endDate}
                  min={editForm.startDate || undefined}
                  ariaLabel="Edit academic year end date"
                  onChange={(next) => setEditForm((f) => ({ ...f, endDate: next }))}
                />
              </AcademicsField>
              <AcademicsField label="Status" required htmlFor="edit-acad-year-status">
                <select
                  id="edit-acad-year-status"
                  required
                  aria-required="true"
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      status: e.target.value as AcademicYearRecord['status'],
                    }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <option value="PLANNED">Planned</option>
                  <option value="ACTIVE">Active</option>
                  <option value="CLOSED">Closed</option>
                </select>
              </AcademicsField>
            </div>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Save changes"
              onCancel={() => setEditingYear(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={
          statusTarget?.nextStatus === 'CLOSED'
            ? `Deactivate "${statusTarget.year.name}"`
            : `Reactivate "${statusTarget?.year.name ?? ''}"`
        }
        description={
          statusTarget?.nextStatus === 'CLOSED'
            ? `Mark "${statusTarget.year.name}" (${statusTarget.year.code}) as closed? It will no longer be the current academic year, and linked records are preserved.`
            : `Reactivate "${statusTarget?.year.name ?? ''}" (${statusTarget?.year.code ?? ''}) so it can be used for active terms and placements?`
        }
        confirmLabel={statusTarget?.nextStatus === 'CLOSED' ? 'Deactivate' : 'Reactivate'}
        destructive={statusTarget?.nextStatus === 'CLOSED'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmYearStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
