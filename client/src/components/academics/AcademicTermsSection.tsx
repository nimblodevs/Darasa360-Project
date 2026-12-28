import React, { useMemo, useState } from 'react';
import { CheckCircle2, Lock, Pencil, Plus } from 'lucide-react';
import type { TermRecord } from '@shared/types.ts';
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

type TermRow = TermRecord & {
  academicYearCode: string;
  academicYearName: string;
  academicYearIsCurrent: boolean;
};

export function AcademicTermsSection({ data }: { data: AcademicsWorkspaceData }) {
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

  const [termYearFilter, setTermYearFilter] = useState<'ALL' | string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('year') || 'ALL';
    } catch {
      return 'ALL';
    }
  });
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [editingTerm, setEditingTerm] = useState<TermRecord | null>(null);
  const [closeTermTarget, setCloseTermTarget] = useState<TermRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [termCodeTouched, setTermCodeTouched] = useState(false);
  const [editForm, setEditForm] = useState({
    code: '',
    name: '',
    sequenceOrder: 1,
    startDate: '',
    endDate: '',
  });

  const currentCalendarYear = new Date().getFullYear();

  const yearMap = useMemo(
    () => new Map(overview.academicYears.map((y) => [y.id, y])),
    [overview.academicYears]
  );

  const openYears = useMemo(
    () => overview.academicYears.filter((y) => y.status !== 'CLOSED'),
    [overview.academicYears]
  );

  const [termForm, setTermForm] = useState({
    academicYearId: '',
    code: '',
    name: 'Term 1',
    sequenceOrder: 1,
    startDate: `${currentCalendarYear}-01-05`,
    endDate: `${currentCalendarYear}-04-03`,
    setCurrent: true,
  });

  const buildDefaultsForYear = (yearId: string) => {
    const year = yearMap.get(yearId);
    const yearTerms = overview.terms.filter((t) => t.academicYearId === yearId);
    const nextOrder = yearTerms.length + 1;
    const prefix = year?.code ?? `AY-${currentCalendarYear}`;
    return {
      academicYearId: yearId,
      code: `${prefix}-T${nextOrder}`,
      name: `Term ${nextOrder}`,
      sequenceOrder: nextOrder,
      startDate: year?.startDate ?? `${currentCalendarYear}-01-05`,
      endDate: year?.endDate ?? `${currentCalendarYear}-04-03`,
      setCurrent: yearTerms.length === 0,
    };
  };

  const openAddTermModal = () => {
    const preferredYear =
      (termYearFilter !== 'ALL' && openYears.some((y) => y.id === termYearFilter)
        ? termYearFilter
        : null) ??
      openYears.find((y) => y.isCurrent)?.id ??
      openYears[0]?.id ??
      '';
    setTermCodeTouched(false);
    setTermForm(buildDefaultsForYear(preferredYear));
    setTermModalOpen(true);
  };

  const openEditTermModal = (term: TermRecord) => {
    setEditForm({
      code: term.code,
      name: term.name,
      sequenceOrder: term.sequenceOrder,
      startDate: term.startDate,
      endDate: term.endDate,
    });
    setEditingTerm(term);
  };

  const handleUpdateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTerm) return;
    setSubmitting(true);
    try {
      await apiFetch(`/terms/${editingTerm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          code: editForm.code.trim().toUpperCase(),
          name: editForm.name.trim(),
          sequenceOrder: editForm.sequenceOrder,
          startDate: editForm.startDate,
          endDate: editForm.endDate,
        }),
      });
      setEditingTerm(null);
      await loadAcademics();
      notify('success', `${editForm.name.trim()} updated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update term.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId || !termForm.academicYearId) return;
    setSubmitting(true);
    try {
      const normalizedCode = termForm.code.trim().toUpperCase();
      await apiFetch(`/schools/${selectedSchoolId}/terms`, {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: termForm.academicYearId,
          code: normalizedCode || undefined,
          name: termForm.name,
          sequenceOrder: termForm.sequenceOrder,
          startDate: termForm.startDate,
          endDate: termForm.endDate,
          setCurrent: termForm.setCurrent,
        }),
      });
      setTermModalOpen(false);
      await loadAcademics();
      notify('success', `${termForm.name} added.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create term.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateTerm = async (term: TermRecord) => {
    try {
      await apiFetch(`/terms/${term.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ACTIVE', setCurrent: true }),
      });
      await loadAcademics();
      notify('success', `${term.name} activated.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to activate term.');
    }
  };

  const handleCloseTerm = async () => {
    if (!closeTermTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/terms/${closeTermTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'CLOSED' }),
      });
      notify('success', `${closeTermTarget.name} closed and locked.`);
      setCloseTermTarget(null);
      await loadAcademics();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to close term.');
    } finally {
      setSubmitting(false);
    }
  };

  const effectiveYearFilter =
    termYearFilter !== 'ALL' && !yearMap.has(termYearFilter) ? 'ALL' : termYearFilter;

  const termRows = useMemo<TermRow[]>(() => {
    const rows = overview.terms.map((t) => {
      const parent = yearMap.get(t.academicYearId);
      return {
        ...t,
        academicYearCode: parent?.code ?? '—',
        academicYearName: parent?.name ?? '—',
        academicYearIsCurrent: Boolean(parent?.isCurrent),
      };
    });
    const filtered =
      effectiveYearFilter === 'ALL'
        ? rows
        : rows.filter((t) => t.academicYearId === effectiveYearFilter);
    return filtered.sort((a, b) => {
      if (a.academicYearIsCurrent !== b.academicYearIsCurrent) {
        return a.academicYearIsCurrent ? -1 : 1;
      }
      if (a.academicYearId !== b.academicYearId) {
        return b.academicYearName.localeCompare(a.academicYearName);
      }
      return a.sequenceOrder - b.sequenceOrder;
    });
  }, [overview.terms, yearMap, effectiveYearFilter]);

  const termColumns = useMemo<ColumnDef<TermRow>[]>(
    () => [
      {
        key: 'sequenceOrder',
        header: '#',
        sortable: true,
        sortValue: (row) => row.sequenceOrder,
        className: 'w-12',
        headerClassName: 'w-12',
        render: (row) => (
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {row.sequenceOrder}
          </span>
        ),
      },
      {
        key: 'code',
        header: 'Term Code',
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
        header: 'Term',
        sortable: true,
        sortValue: (row) => row.name.toLowerCase(),
        render: (row) => (
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="font-medium text-slate-900 dark:text-slate-100">{row.name}</span>
            {row.isCurrent && (
              <span className="text-[11px] font-medium text-[#228B22] dark:text-[#4ade80]">
                · Active Term
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'academicYear',
        header: 'Academic Year',
        sortable: true,
        sortValue: (row) => row.academicYearName.toLowerCase(),
        render: (row) => (
          <div className="flex items-center gap-1.5 text-xs whitespace-nowrap">
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              {row.academicYearCode}
            </span>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <span className="text-slate-700 dark:text-slate-300">
              {row.academicYearName}
              {row.academicYearIsCurrent && (
                <span className="text-slate-400 dark:text-slate-500"> (Current)</span>
              )}
            </span>
          </div>
        ),
      },
      {
        key: 'dates',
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
        key: 'status',
        header: 'Status',
        sortable: true,
        sortValue: (row) => row.status,
        render: (row) =>
          row.status === 'CLOSED' ? (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
              <Lock className="w-3 h-3" />
              Closed
            </span>
          ) : (
            <span className={`text-xs ${statusTextClass(row.status)}`}>{row.status}</span>
          ),
      },
      {
        key: 'actions',
        header: 'Actions',
        align: 'right',
        exportable: false,
        render: (row) =>
          canManage && row.status !== 'CLOSED' ? (
            <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
              <AcademicsIconButton
                label={`Edit ${row.name}`}
                onClick={() => openEditTermModal(row)}
              >
                <Pencil className="w-3.5 h-3.5" />
              </AcademicsIconButton>
              {!row.isCurrent && (
                <AcademicsIconButton
                  label={`Activate ${row.name}`}
                  tone="primary"
                  onClick={() => handleActivateTerm(row)}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </AcademicsIconButton>
              )}
              <AcademicsIconButton
                label={`Close ${row.name}`}
                tone="danger"
                onClick={() => setCloseTermTarget(row)}
              >
                <Lock className="w-3.5 h-3.5" />
              </AcademicsIconButton>
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canManage]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Only one active term per academic year may be current. Closed terms are locked against edits.
        </p>
        {canManage && (
          <div className="flex items-center gap-2 shrink-0">
            {openYears.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('/app/academics/years')}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Go to Academic Years
              </button>
            )}
            <button
              type="button"
              disabled={openYears.length === 0}
              onClick={openAddTermModal}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add term</span>
            </button>
          </div>
        )}
      </div>

      <DataTable
        columns={termColumns}
        rows={termRows}
        rowKey={(r) => r.id}
        countLabel="terms"
        totalUnfilteredCount={overview.terms.length}
        loading={isInitialLoading}
        refreshing={isRefreshing}
        onRefresh={loadAcademics}
        searchable
        searchPlaceholder="Search term code, name, or year…"
        toolbar={
          overview.academicYears.length > 0 ? (
            <select
              aria-label="Filter terms by academic year"
              value={effectiveYearFilter}
              onChange={(e) => setTermYearFilter(e.target.value)}
              className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All academic years</option>
              {overview.academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.code} · {y.name}
                  {y.isCurrent ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          ) : undefined
        }
        emptyTitle="No terms configured"
        emptyDescription={
          openYears.length === 0
            ? 'Create an academic year first, then add terms to its schedule.'
            : 'Use “Add term” to build your academic term calendar.'
        }
      />

      {termModalOpen && (
        <AcademicsModalShell title="Add Term" onClose={() => setTermModalOpen(false)}>
          <form onSubmit={handleCreateTerm} className="space-y-4">
            <AcademicsField label="Academic Year" required htmlFor="acad-term-year">
              <select
                id="acad-term-year"
                required
                aria-required="true"
                value={termForm.academicYearId}
                onChange={(e) => {
                  const nextYearId = e.target.value;
                  setTermCodeTouched(false);
                  setTermForm(buildDefaultsForYear(nextYearId));
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              >
                {openYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.code} · {y.name}
                    {y.isCurrent ? ' (Current)' : ''}
                  </option>
                ))}
              </select>
            </AcademicsField>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Term Code" htmlFor="acad-term-code">
                <input
                  id="acad-term-code"
                  type="text"
                  maxLength={24}
                  placeholder={`${yearMap.get(termForm.academicYearId)?.code ?? `AY-${currentCalendarYear}`}-T${termForm.sequenceOrder}`}
                  value={termForm.code}
                  onChange={(e) => {
                    setTermCodeTouched(true);
                    setTermForm((f) => ({ ...f, code: e.target.value.toUpperCase() }));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Term Name" required htmlFor="acad-term-name">
                <input
                  id="acad-term-name"
                  type="text"
                  required
                  aria-required="true"
                  value={termForm.name}
                  onChange={(e) => setTermForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Order" required htmlFor="acad-term-order">
                <input
                  id="acad-term-order"
                  type="number"
                  min={1}
                  max={12}
                  required
                  aria-required="true"
                  value={termForm.sequenceOrder}
                  onChange={(e) => {
                    const nextOrder = Number(e.target.value);
                    const parentYear = yearMap.get(termForm.academicYearId);
                    setTermForm((f) => ({
                      ...f,
                      sequenceOrder: nextOrder,
                      code:
                        !termCodeTouched && parentYear && Number.isFinite(nextOrder) && nextOrder > 0
                          ? `${parentYear.code}-T${nextOrder}`
                          : f.code,
                    }));
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Start Date" required>
                <DatePicker
                  required
                  value={termForm.startDate}
                  max={termForm.endDate || undefined}
                  ariaLabel="Term start date"
                  onChange={(next) => setTermForm((f) => ({ ...f, startDate: next }))}
                />
              </AcademicsField>
              <AcademicsField label="End Date" required>
                <DatePicker
                  required
                  value={termForm.endDate}
                  min={termForm.startDate || undefined}
                  ariaLabel="Term end date"
                  onChange={(next) => setTermForm((f) => ({ ...f, endDate: next }))}
                />
              </AcademicsField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={termForm.setCurrent}
                onChange={(e) => setTermForm((f) => ({ ...f, setCurrent: e.target.checked }))}
                className="accent-[#228B22]"
              />
              Set as active term
            </label>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Add term"
              onCancel={() => setTermModalOpen(false)}
            />
          </form>
        </AcademicsModalShell>
      )}

      {editingTerm && (
        <AcademicsModalShell
          title={`Edit Term · ${editingTerm.code}`}
          onClose={() => setEditingTerm(null)}
        >
          <form onSubmit={handleUpdateTerm} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AcademicsField label="Term Code" required htmlFor="edit-acad-term-code">
                <input
                  id="edit-acad-term-code"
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
              <AcademicsField label="Term Name" required htmlFor="edit-acad-term-name">
                <input
                  id="edit-acad-term-name"
                  type="text"
                  required
                  aria-required="true"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
              <AcademicsField label="Order" required htmlFor="edit-acad-term-order">
                <input
                  id="edit-acad-term-order"
                  type="number"
                  min={1}
                  max={12}
                  required
                  aria-required="true"
                  value={editForm.sequenceOrder}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, sequenceOrder: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <AcademicsField label="Start Date" required>
                <DatePicker
                  required
                  value={editForm.startDate}
                  max={editForm.endDate || undefined}
                  ariaLabel="Edit term start date"
                  onChange={(next) => setEditForm((f) => ({ ...f, startDate: next }))}
                />
              </AcademicsField>
              <AcademicsField label="End Date" required>
                <DatePicker
                  required
                  value={editForm.endDate}
                  min={editForm.startDate || undefined}
                  ariaLabel="Edit term end date"
                  onChange={(next) => setEditForm((f) => ({ ...f, endDate: next }))}
                />
              </AcademicsField>
            </div>
            <AcademicsModalFooter
              submitting={submitting}
              submitLabel="Save changes"
              onCancel={() => setEditingTerm(null)}
            />
          </form>
        </AcademicsModalShell>
      )}

      <ConfirmDialog
        open={Boolean(closeTermTarget)}
        title={`Close ${closeTermTarget?.name ?? 'term'}?`}
        description="Closing this term locks it permanently so attendance, assessment, and enrollment history remain immutable."
        confirmLabel="Close term"
        destructive
        busy={submitting}
        onCancel={() => setCloseTermTarget(null)}
        onConfirm={handleCloseTerm}
      />
    </div>
  );
}
