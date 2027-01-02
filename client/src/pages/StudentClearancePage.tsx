import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  Button,
  EmptyState,
  Field,
  InfoCard,
  Input,
  SearchableSelect,
  SectionCard,
  SegmentedTabs,
  Select,
  StatusText,
  Textarea,
  INPUT_CLS,
} from '../components/ui/index.ts';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type ClearanceType = 'MODULE_COMPLETION' | 'GRADUATION' | 'WITHDRAWAL';

interface StudentClearanceRecord {
  id: string;
  certificateNumber: string;
  schoolId: string;
  studentId: string;
  studentName: string | null;
  admissionNumber: string | null;
  clearanceType: ClearanceType;
  feesCleared: boolean;
  libraryCleared: boolean;
  attachmentCompleted: boolean;
  examsCleared: boolean;
  certificateCollected: boolean;
  isFullyCleared: boolean;
  headteacherReport: string | null;
  remarks: string | null;
  clearedDate: string | null;
  createdAt: string;
}

interface LeavingCertificatePayload {
  certificateNumber: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  admissionNumber: string | null;
  clearanceType: ClearanceType;
  clearedDate: string;
  headteacherReport: string | null;
  departmentsCleared: string[];
  issuedAt: string;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
}

function typeLabel(t: ClearanceType): string {
  switch (t) {
    case 'GRADUATION':
      return 'Graduation';
    case 'MODULE_COMPLETION':
      return 'Module Completion';
    default:
      return 'Withdrawal';
  }
}

export function StudentClearancePage() {
  const { activeContext, hasPermission } = useAuth();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';
  const canUpdate = hasPermission('student.update');

  const [clearances, setClearances] = useState<StudentClearanceRecord[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<'ALL' | ClearanceType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState({
    studentId: '',
    studentName: '',
    admissionNumber: '',
    clearanceType: 'GRADUATION' as ClearanceType,
    headteacherReport: '',
    remarks: '',
  });

  const [certificate, setCertificate] = useState<LeavingCertificatePayload | null>(null);

  const loadData = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError(null);
    try {
      const [clrRes, stRes] = await Promise.all([
        apiFetch<{ clearances: StudentClearanceRecord[] }>(`/v1/students/clearance/schools/${schoolId}`),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({
          items: [] as StudentOption[],
        })),
      ]);
      setClearances(Array.isArray(clrRes.clearances) ? clrRes.clearances : []);
      setStudents(Array.isArray(stRes.items) ? stRes.items : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load clearance records.';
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

  const filteredClearances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clearances.filter((c) => {
      if (typeFilter !== 'ALL' && c.clearanceType !== typeFilter) return false;
      if (!q) return true;
      return (
        c.certificateNumber.toLowerCase().includes(q) ||
        (c.studentName ?? '').toLowerCase().includes(q) ||
        (c.admissionNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [clearances, typeFilter, searchQuery]);

  const stats = useMemo(() => {
    const fullyCleared = clearances.filter((c) => c.isFullyCleared).length;
    const collected = clearances.filter((c) => c.certificateCollected).length;
    return {
      total: clearances.length,
      fullyCleared,
      pending: clearances.length - fullyCleared,
      collected,
    };
  }, [clearances]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !form.studentId.trim()) {
      notify('error', 'Select a student or enter a student ID.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/v1/students/clearance/schools/${schoolId}`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: form.studentId.trim(),
          studentName: form.studentName.trim() || null,
          admissionNumber: form.admissionNumber.trim() || null,
          clearanceType: form.clearanceType,
          headteacherReport: form.headteacherReport.trim() || null,
          remarks: form.remarks.trim() || null,
        }),
      });
      notify('success', 'Student clearance initiated.');
      setShowCreateModal(false);
      setForm({
        studentId: '',
        studentName: '',
        admissionNumber: '',
        clearanceType: 'GRADUATION',
        headteacherReport: '',
        remarks: '',
      });
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not initiate clearance.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (
    record: StudentClearanceRecord,
    field:
      | 'feesCleared'
      | 'libraryCleared'
      | 'attachmentCompleted'
      | 'examsCleared'
      | 'certificateCollected'
  ) => {
    if (!schoolId || !canUpdate) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ clearance: StudentClearanceRecord }>(
        `/v1/students/clearance/schools/${schoolId}/${record.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ [field]: !record[field] }),
        }
      );
      setClearances((prev) => prev.map((c) => (c.id === record.id ? res.clearance : c)));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not update clearance checklist.');
    } finally {
      setBusy(false);
    }
  };

  const handleViewCertificate = async (record: StudentClearanceRecord) => {
    if (!schoolId) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ certificate: LeavingCertificatePayload }>(
        `/v1/students/clearance/schools/${schoolId}/${record.id}/leaving-certificate`
      );
      setCertificate(res.certificate);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Student clearance is incomplete.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Student Clearance" breadcrumb="Students / Clearance">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Manage departmental clearance checklists across finance, library, examinations, and projects before issuing official leaving certificates.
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
            {canUpdate && (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreateModal(true)}>
                Initiate Clearance
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <InfoCard label="Total records" value={stats.total} icon={ClipboardCheck} />
          <InfoCard
            label="Fully cleared"
            value={stats.fullyCleared}
            icon={CheckCircle2}
            tone="positive"
          />
          <InfoCard label="Pending departments" value={stats.pending} icon={Clock} />
          <InfoCard label="Certificates collected" value={stats.collected} icon={FileCheck2} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs<'ALL' | ClearanceType>
            ariaLabel="Filter clearances by type"
            value={typeFilter}
            onChange={setTypeFilter}
            items={[
              { id: 'ALL', label: 'All' },
              { id: 'GRADUATION', label: 'Graduation' },
              { id: 'MODULE_COMPLETION', label: 'Module Completion' },
              { id: 'WITHDRAWAL', label: 'Withdrawal' },
            ]}
          />

          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search certificate #, name, or adm #..."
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
                <th className="py-3 px-4 font-medium">Student & certificate</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-3 font-medium text-center">Fees</th>
                <th className="py-3 px-3 font-medium text-center">Library</th>
                <th className="py-3 px-3 font-medium text-center">Exams</th>
                <th className="py-3 px-3 font-medium text-center">Projects</th>
                <th className="py-3 px-3 font-medium text-center">Collected</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Certificate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && clearances.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="py-4 px-4">
                      <div className="h-5 rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
                    </td>
                  </tr>
                ))
              ) : filteredClearances.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyState
                      icon={ClipboardCheck}
                      title="No clearance records found"
                      description="Initiate a student clearance checklist to begin departmental sign-off."
                      actionLabel={canUpdate && clearances.length === 0 ? 'Initiate First Clearance' : undefined}
                      actionIcon={<Plus className="h-3.5 w-3.5" />}
                      onAction={canUpdate && clearances.length === 0 ? () => setShowCreateModal(true) : undefined}
                    />
                  </td>
                </tr>
              ) : (
                filteredClearances.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {c.studentName || c.studentId}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {c.certificateNumber}
                        {c.admissionNumber ? ` · ${c.admissionNumber}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {typeLabel(c.clearanceType)}
                    </td>
                    {(
                      ['feesCleared', 'libraryCleared', 'examsCleared', 'attachmentCompleted', 'certificateCollected'] as const
                    ).map((field) => {
                      const notApplicable = field === 'attachmentCompleted' && c.clearanceType === 'WITHDRAWAL';
                      return (
                        <td key={field} className="py-3 px-3 text-center">
                          {notApplicable ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={c[field]}
                              disabled={!canUpdate || busy}
                              onChange={() => void handleToggle(c, field)}
                              className="h-4 w-4 accent-[#228B22] rounded cursor-pointer disabled:cursor-not-allowed"
                            />
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3 px-4">
                      <StatusText
                        status={c.isFullyCleared ? 'CLEARED' : 'IN_PROGRESS'}
                        label={c.isFullyCleared ? 'Cleared' : 'In Progress'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={!c.isFullyCleared || busy}
                        onClick={() => void handleViewCertificate(c)}
                        className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline disabled:text-slate-400 disabled:no-underline whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                      >
                        Leaving Certificate
                      </button>
                    </td>
                  </tr>
                ))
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
                Initiate Student Clearance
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
                      admissionNumber: opt?.meta ?? '',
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

              <Field label="Clearance Type">
                <Select
                  value={form.clearanceType}
                  onChange={(e) => setForm({ ...form, clearanceType: e.target.value as ClearanceType })}
                >
                  <option value="GRADUATION">Graduation</option>
                  <option value="MODULE_COMPLETION">Module Completion</option>
                  <option value="WITHDRAWAL">Withdrawal / Transfer</option>
                </Select>
              </Field>

              <Field label="Headteacher Report">
                <Textarea
                  rows={2}
                  placeholder="Conduct and participation summary for leaving certificate..."
                  value={form.headteacherReport}
                  onChange={(e) => setForm({ ...form, headteacherReport: e.target.value })}
                />
              </Field>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Start Clearance
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {certificate && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-modal-in space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Official School Leaving Certificate
                </p>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {certificate.schoolName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCertificate(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-slate-500">Certificate number</p>
                  <p className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {certificate.certificateNumber}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Date cleared</p>
                  <p className="font-mono text-slate-900 dark:text-slate-100">
                    {certificate.clearedDate}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Learner name</p>
                  <p className="font-medium text-slate-900 dark:text-slate-100">
                    {certificate.studentName}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Admission number</p>
                  <p className="font-mono text-slate-900 dark:text-slate-100">
                    {certificate.admissionNumber ?? '—'}
                  </p>
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500">Departments cleared</p>
                <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                  {certificate.departmentsCleared.join(' · ')}
                </p>
              </div>
              {certificate.headteacherReport && (
                <div>
                  <p className="text-xs text-slate-500">Headteacher report</p>
                  <p className="text-slate-700 dark:text-slate-300 mt-0.5">
                    {certificate.headteacherReport}
                  </p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCertificate(null)}>
                Close
              </Button>
              <Button leftIcon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
                Print Certificate
              </Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
