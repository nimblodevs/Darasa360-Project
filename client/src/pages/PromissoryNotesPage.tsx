import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  Button,
  DatePicker,
  EmptyState,
  Field,
  InfoCard,
  Input,
  SearchableSelect,
  SectionCard,
  SegmentedTabs,
  StatusText,
  Textarea,
  INPUT_CLS,
} from '../components/ui/index.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type PromissoryStatus = 'PENDING' | 'HONOURED' | 'OVERDUE' | 'CANCELLED';

interface PromissoryPaymentEntry {
  id: string;
  amountCents: number;
  reference: string | null;
  recordedAt: string;
  recordedByUserId: string;
}

interface PromissoryNoteRecord {
  id: string;
  noteNumber: string;
  schoolId: string;
  studentId: string;
  studentName: string | null;
  parentName: string;
  parentPhone: string;
  amountPromisedCents: number;
  amountPaidCents: number;
  promisedPaymentDate: string;
  status: PromissoryStatus;
  remarks: string | null;
  payments: PromissoryPaymentEntry[];
  honouredAt: string | null;
  createdAt: string;
}

interface PromissorySummary {
  totalNotes: number;
  pendingCount: number;
  overdueCount: number;
  honouredCount: number;
  cancelledCount: number;
  totalPromisedPendingCents: number;
  totalCollectedCents: number;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
}

function fmtKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function PromissoryNotesPage() {
  const { activeContext, hasPermission } = useAuth();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';
  const canManage = hasPermission('finance.manage');

  const [notes, setNotes] = useState<PromissoryNoteRecord[]>([]);
  const [summary, setSummary] = useState<PromissorySummary>({
    totalNotes: 0,
    pendingCount: 0,
    overdueCount: 0,
    honouredCount: 0,
    cancelledCount: 0,
    totalPromisedPendingCents: 0,
    totalCollectedCents: 0,
  });
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | PromissoryStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState({
    studentId: '',
    studentName: '',
    parentName: '',
    parentPhone: '',
    amountKes: '',
    promisedPaymentDate: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    remarks: '',
  });

  const [paymentTarget, setPaymentTarget] = useState<PromissoryNoteRecord | null>(null);
  const [paymentAmountKes, setPaymentAmountKes] = useState('');
  const [paymentReference, setPaymentReference] = useState('');

  const loadData = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError(null);
    try {
      const [notesRes, studentsRes] = await Promise.all([
        apiFetch<{ notes: PromissoryNoteRecord[]; summary: PromissorySummary }>(
          `/v1/finance/promissory-notes/schools/${schoolId}`
        ),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({
          items: [] as StudentOption[],
        })),
      ]);
      setNotes(Array.isArray(notesRes.notes) ? notesRes.notes : []);
      if (notesRes.summary) setSummary(notesRes.summary);
      setStudents(Array.isArray(studentsRes.items) ? studentsRes.items : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load promissory notes.';
      setError(msg);
      notify('error', msg);
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentOptions = useMemo(
    () =>
      students.map((s) => ({
        value: s.id,
        label: `${s.firstName} ${s.lastName}`,
        meta: s.admissionNumber,
      })),
    [students]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((n) => {
      if (statusFilter !== 'ALL' && n.status !== statusFilter) return false;
      if (!q) return true;
      return (
        n.noteNumber.toLowerCase().includes(q) ||
        (n.studentName ?? '').toLowerCase().includes(q) ||
        n.parentName.toLowerCase().includes(q) ||
        n.parentPhone.toLowerCase().includes(q)
      );
    });
  }, [notes, statusFilter, searchQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    const amountCents = Math.round((Number(form.amountKes) || 0) * 100);
    if (amountCents <= 0) {
      notify('error', 'Enter a valid promised amount greater than zero.');
      return;
    }
    const studentId = form.studentId.trim();
    if (!studentId) {
      notify('error', 'Select a student or enter a student ID.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/promissory-notes/schools/${schoolId}`, {
        method: 'POST',
        body: JSON.stringify({
          studentId,
          studentName: form.studentName.trim() || null,
          parentName: form.parentName.trim(),
          parentPhone: form.parentPhone.trim(),
          amountPromisedCents: amountCents,
          promisedPaymentDate: form.promisedPaymentDate,
          remarks: form.remarks.trim() || null,
        }),
      });
      notify('success', 'Promissory note recorded.');
      setShowCreateModal(false);
      setForm({
        studentId: '',
        studentName: '',
        parentName: '',
        parentPhone: '',
        amountKes: '',
        promisedPaymentDate: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
        remarks: '',
      });
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create promissory note.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !paymentTarget) return;
    const amountCents = Math.round((Number(paymentAmountKes) || 0) * 100);
    if (amountCents <= 0) {
      notify('error', 'Enter a valid payment amount.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/promissory-notes/schools/${schoolId}/${paymentTarget.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountCents,
          reference: paymentReference.trim() || null,
        }),
      });
      notify('success', 'Payment applied to promissory note.');
      setPaymentTarget(null);
      setPaymentAmountKes('');
      setPaymentReference('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not record payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateStatus = async (noteId: string, status: PromissoryStatus) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/finance/promissory-notes/schools/${schoolId}/${noteId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify('success', `Promissory note marked as ${status.toLowerCase()}.`);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Promissory Notes" breadcrumb="Finance / Promissory Notes">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Track parent fee payment commitments, monitor upcoming and overdue due dates, and reconcile partial or full payments.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              loading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadData()}
            >
              Refresh
            </Button>
            {canManage && (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreateModal(true)}>
                New Commitment
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <InfoCard
            label="Outstanding commitments"
            value={fmtKes(summary.totalPromisedPendingCents)}
            icon={Banknote}
          />
          <InfoCard label="Pending notes" value={summary.pendingCount} icon={Clock} />
          <InfoCard
            label="Overdue notes"
            value={summary.overdueCount}
            icon={AlertTriangle}
            tone={summary.overdueCount > 0 ? 'danger' : 'default'}
          />
          <InfoCard
            label="Honoured notes"
            value={summary.honouredCount}
            icon={CheckCircle2}
            tone="positive"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs<'ALL' | PromissoryStatus>
            ariaLabel="Filter promissory notes by status"
            value={statusFilter}
            onChange={setStatusFilter}
            items={[
              { id: 'ALL', label: 'All' },
              { id: 'PENDING', label: 'Pending' },
              { id: 'OVERDUE', label: 'Overdue' },
              { id: 'HONOURED', label: 'Honoured' },
              { id: 'CANCELLED', label: 'Cancelled' },
            ]}
          />

          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search note #, student, or parent..."
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <SectionCard bodyClassName="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Reference</th>
                <th className="py-3 px-4 font-medium">Student & parent</th>
                <th className="py-3 px-4 font-medium">Due date</th>
                <th className="py-3 px-4 font-medium text-right">Promised</th>
                <th className="py-3 px-4 font-medium text-right">Paid</th>
                <th className="py-3 px-4 font-medium">Status</th>
                {canManage && <th className="py-3 px-4 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && notes.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={canManage ? 7 : 6} className="py-4 px-4">
                      <div className="h-5 rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
                    </td>
                  </tr>
                ))
              ) : filteredNotes.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 7 : 6}>
                    <EmptyState
                      icon={Banknote}
                      title="No promissory notes found"
                      description="No promissory notes match the current filter."
                      actionLabel={canManage && notes.length === 0 ? 'Log First Commitment' : undefined}
                      actionIcon={<Plus className="h-3.5 w-3.5" />}
                      onAction={canManage && notes.length === 0 ? () => setShowCreateModal(true) : undefined}
                    />
                  </td>
                </tr>
              ) : (
                filteredNotes.map((n) => {
                  const remaining = Math.max(0, n.amountPromisedCents - n.amountPaidCents);
                  return (
                    <tr key={n.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {n.noteNumber}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {n.studentName || n.studentId}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {n.parentName} · {n.parentPhone}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {n.promisedPaymentDate}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtKes(n.amountPromisedCents)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {fmtKes(n.amountPaidCents)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={n.status} />
                      </td>
                      {canManage && (
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            {(n.status === 'PENDING' || n.status === 'OVERDUE') && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setPaymentTarget(n);
                                    setPaymentAmountKes(String(remaining / 100));
                                    setPaymentReference('');
                                  }}
                                  className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  Record Payment
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleUpdateStatus(n.id, 'CANCELLED')}
                                  className="text-xs font-medium text-slate-500 hover:text-rose-600 hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </SectionCard>
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-modal-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                New Promissory Note
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              {students.length > 0 ? (
                <SearchableSelect
                  label="Student"
                  required
                  options={studentOptions}
                  value={form.studentId}
                  placeholder={`Select student (${students.length} available)`}
                  searchPlaceholder="Search by name or admission number…"
                  onChange={(val, opt) =>
                    setForm({
                      ...form,
                      studentId: val,
                      studentName: opt?.label ?? '',
                    })
                  }
                />
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Student ID" required>
                    <Input
                      required
                      placeholder="Student ID"
                      value={form.studentId}
                      onChange={(e) => setForm({ ...form, studentId: e.target.value })}
                    />
                  </Field>
                  <Field label="Student Name">
                    <Input
                      placeholder="Student Name"
                      value={form.studentName}
                      onChange={(e) => setForm({ ...form, studentName: e.target.value })}
                    />
                  </Field>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field label="Parent / Guardian Name" required>
                  <Input
                    required
                    value={form.parentName}
                    onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                  />
                </Field>
                <Field label="Parent Phone" required>
                  <Input
                    required
                    placeholder="+2547..."
                    value={form.parentPhone}
                    onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Promised Amount (KES)" required>
                  <Input
                    required
                    mono
                    type="number"
                    min="1"
                    step="0.01"
                    value={form.amountKes}
                    onChange={(e) => setForm({ ...form, amountKes: e.target.value })}
                  />
                </Field>
                <Field label="Promised Payment Date" required>
                  <DatePicker
                    size="lg"
                    required
                    value={form.promisedPaymentDate}
                    onChange={(val) => setForm({ ...form, promisedPaymentDate: val })}
                  />
                </Field>
              </div>

              <Field label="Remarks">
                <Textarea
                  rows={2}
                  value={form.remarks}
                  onChange={(e) => setForm({ ...form, remarks: e.target.value })}
                />
              </Field>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Save Commitment
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {paymentTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-modal-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Record Payment · {paymentTarget.noteNumber}
              </h2>
              <button
                type="button"
                onClick={() => setPaymentTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Remaining balance:{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                {fmtKes(Math.max(0, paymentTarget.amountPromisedCents - paymentTarget.amountPaidCents))}
              </span>
            </p>
            <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-4">
              <Field label="Amount Received (KES)" required>
                <Input
                  required
                  mono
                  type="number"
                  min="1"
                  step="0.01"
                  value={paymentAmountKes}
                  onChange={(e) => setPaymentAmountKes(e.target.value)}
                />
              </Field>
              <Field label="M-Pesa / Receipt Reference">
                <Input
                  placeholder="Optional reference code"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setPaymentTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Apply Payment
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
