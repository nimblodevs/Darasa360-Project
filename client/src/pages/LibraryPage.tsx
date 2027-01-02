import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  BookOpen,
  Download,
  Layers,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { DatePicker } from '../components/ui/index.ts';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type LibraryTab = 'catalog' | 'circulation' | 'textbooks' | 'reservations' | 'policies';

interface TitleRecord {
  id: string;
  title: string;
  author: string;
  publisher: string | null;
  isbn: string | null;
  category: 'TEXTBOOK' | 'STORYBOOK' | 'REFERENCE' | 'PERIODICAL' | 'DIGITAL';
  curriculum: 'CBC' | '8-4-4' | 'IGCSE' | 'GENERAL';
  subject: string | null;
  gradeLevel: string | null;
  replacementCostCents: number;
  shelfLocation: string | null;
  totalCopies: number;
  availableCopies: number;
  issuedCopies: number;
  reservedCopies: number;
  lostCopies: number;
}

interface CopyRecord {
  id: string;
  titleId: string;
  title: string;
  accessionNumber: string;
  barcode: string;
  condition: string;
  status: string;
  shelfLocation: string | null;
}

interface LoanRecord {
  id: string;
  copyId: string;
  titleName: string;
  accessionNumber: string;
  barcode: string;
  borrowerType: 'STUDENT' | 'TEACHER' | 'NON_TEACHING_STAFF';
  borrowerName: string;
  borrowerIdentifier: string;
  loanType: 'GENERAL' | 'TERMLY_TEXTBOOK';
  issuedAt: string;
  dueDate: string;
  returnedAt: string | null;
  status: 'ACTIVE' | 'RETURNED' | 'OVERDUE' | 'LOST';
  fineAssessedCents: number;
  fineWaivedCents: number;
}

interface ReservationRecord {
  id: string;
  titleId: string;
  titleName: string;
  borrowerType: string;
  borrowerName: string;
  status: string;
  queuePosition: number;
  reservedAccessionNumber: string | null;
  holdExpiresAt: string | null;
}

interface BorrowPolicy {
  borrowerType: 'STUDENT' | 'TEACHER' | 'NON_TEACHING_STAFF';
  maxActiveLoans: number;
  loanDurationDays: number;
  maxRenewals: number;
  gracePeriodDays: number;
  dailyOverdueFineCents: number;
  maxFineCents: number;
}

interface ClearanceResult {
  borrowerType: 'STUDENT' | 'STAFF';
  isCleared: boolean;
  activeLoansCount: number;
  overdueLoansCount: number;
  lostLoansCount: number;
  outstandingFineCents: number;
}

interface StudentOption { id: string; firstName: string; lastName: string; admissionNumber: string; }
interface StaffOption { id: string; fullName: string; }
interface ClassOption { id: string; name: string; }

const VALID_TABS: LibraryTab[] = ['catalog', 'circulation', 'textbooks', 'reservations', 'policies'];

function formatKes(cents: number): string {
  return `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function LibraryPage() {
  const { activeContext, hasPermission } = useAuth();
  const { search, navigate } = useRouter();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';

  const canManage = hasPermission('library.manage');
  const canCirculate = hasPermission('library.circulate') || canManage;

  const currentTab = useMemo<LibraryTab>(() => {
    const raw = new URLSearchParams(search).get('tab') as LibraryTab | null;
    return raw && VALID_TABS.includes(raw) ? raw : 'catalog';
  }, [search]);

  const setTab = (tab: LibraryTab) => navigate(`/app/library?tab=${tab}`, true);

  const [titles, setTitles] = useState<TitleRecord[]>([]);
  const [copies, setCopies] = useState<CopyRecord[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [policies, setPolicies] = useState<BorrowPolicy[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);

  const [catalogQuery, setCatalogQuery] = useState('');
  const [scanBarcodeInput, setScanBarcodeInput] = useState('');
  const [bulkClassId, setBulkClassId] = useState('');
  const [bulkTitleId, setBulkTitleId] = useState('');
  const [bulkDueDate, setBulkDueDate] = useState(
    new Date(Date.now() + 75 * 86_400_000).toISOString().slice(0, 10)
  );
  const [clearanceTargetId, setClearanceTargetId] = useState('');
  const [clearanceResult, setClearanceResult] = useState<ClearanceResult | null>(null);

  const [showTitleModal, setShowTitleModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [showResModal, setShowResModal] = useState(false);

  const [titleForm, setTitleForm] = useState({
    title: '',
    author: '',
    isbn: '',
    category: 'TEXTBOOK' as TitleRecord['category'],
    curriculum: 'CBC' as TitleRecord['curriculum'],
    subject: '',
    gradeLevel: '',
    replacementCostKes: 900,
    shelfLocation: '',
    initialCopies: 3,
  });
  const [issueForm, setIssueForm] = useState({
    barcode: '',
    borrowerType: 'STUDENT' as LoanRecord['borrowerType'],
    borrowerId: '',
    loanType: 'GENERAL' as LoanRecord['loanType'],
  });
  const [resForm, setResForm] = useState({
    titleId: '',
    borrowerType: 'STUDENT' as LoanRecord['borrowerType'],
    borrowerId: '',
  });

  const loadAll = useCallback(async () => {
    if (!schoolId) return;
    try {
      const [tRes, cRes, lRes, rRes, pRes, stRes, sfRes, acRes] = await Promise.all([
        apiFetch<{ titles: TitleRecord[] }>(`/v1/library/schools/${schoolId}/titles`),
        apiFetch<{ copies: CopyRecord[] }>(`/v1/library/schools/${schoolId}/copies`),
        apiFetch<{ loans: LoanRecord[] }>(`/v1/library/schools/${schoolId}/loans`),
        apiFetch<{ reservations: ReservationRecord[] }>(`/v1/library/schools/${schoolId}/reservations`),
        apiFetch<{ policies: BorrowPolicy[] }>(`/v1/library/schools/${schoolId}/policies`),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({ items: [] as StudentOption[] })),
        apiFetch<{ staff: StaffOption[] }>(`/schools/${schoolId}/staff`).catch(() => ({ staff: [] as StaffOption[] })),
        apiFetch<{ classes: ClassOption[] }>(`/schools/${schoolId}/academics`).catch(() => ({ classes: [] as ClassOption[] })),
      ]);
      setTitles(Array.isArray(tRes.titles) ? tRes.titles : []);
      setCopies(Array.isArray(cRes.copies) ? cRes.copies : []);
      setLoans(Array.isArray(lRes.loans) ? lRes.loans : []);
      setReservations(Array.isArray(rRes.reservations) ? rRes.reservations : []);
      setPolicies(Array.isArray(pRes.policies) ? pRes.policies : []);
      setStudents(Array.isArray(stRes.items) ? stRes.items : []);
      setStaff(Array.isArray(sfRes.staff) ? sfRes.staff : []);
      setClasses(Array.isArray(acRes.classes) ? acRes.classes : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load library data.');
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredTitles = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return titles;
    return titles.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.author.toLowerCase().includes(q) ||
        (t.subject ?? '').toLowerCase().includes(q) ||
        (t.gradeLevel ?? '').toLowerCase().includes(q)
    );
  }, [titles, catalogQuery]);

  const activeLoansCount = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE').length;
  const overdueLoansCount = loans.filter((l) => l.status === 'OVERDUE').length;

  const handleCreateTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/library/schools/${schoolId}/titles`, {
        method: 'POST',
        body: JSON.stringify({
          title: titleForm.title,
          author: titleForm.author,
          isbn: titleForm.isbn || null,
          category: titleForm.category,
          curriculum: titleForm.curriculum,
          subject: titleForm.subject || null,
          gradeLevel: titleForm.gradeLevel || null,
          replacementCostCents: Math.round(Number(titleForm.replacementCostKes) * 100),
          shelfLocation: titleForm.shelfLocation || null,
          initialCopies: Number(titleForm.initialCopies),
        }),
      });
      notify('success', 'Title added to catalog with barcoded copies.');
      setShowTitleModal(false);
      setTitleForm({ ...titleForm, title: '', author: '', isbn: '', subject: '', gradeLevel: '', shelfLocation: '' });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not add title.');
    }
  };

  const handleDownloadBarcodeLabels = async () => {
    const ids = copies.slice(0, 24).map((c) => c.id);
    if (ids.length === 0) {
      notify('error', 'No physical copies available to print.');
      return;
    }
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/library/schools/${schoolId}/copies/print-labels.pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ copyIds: ids }),
      });
      downloadBlob(blob, filename ?? 'library-barcode-labels.pdf');
      notify('success', 'Barcode labels PDF downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'PDF generation failed.');
    }
  };

  const handleScanReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanBarcodeInput.trim()) return;
    try {
      const res = await apiFetch<{ loan: LoanRecord; heldForReservation: ReservationRecord | null }>(
        `/v1/library/schools/${schoolId}/loans/scan-return`,
        {
          method: 'POST',
          body: JSON.stringify({ barcodeOrAccession: scanBarcodeInput.trim(), conditionIn: 'GOOD' }),
        }
      );
      const holdMsg = res.heldForReservation
        ? ` Held 48h for ${res.heldForReservation.borrowerName}.`
        : '';
      const fineMsg = res.loan.fineAssessedCents > 0 ? ` Fine: ${formatKes(res.loan.fineAssessedCents)}.` : '';
      notify('success', `Returned ${res.loan.accessionNumber}.${fineMsg}${holdMsg}`);
      setScanBarcodeInput('');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Scan return failed.');
    }
  };

  const handleIssueLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/v1/library/schools/${schoolId}/loans/issue`, {
        method: 'POST',
        body: JSON.stringify(issueForm),
      });
      notify('success', 'Book issued.');
      setShowIssueModal(false);
      setIssueForm({ ...issueForm, barcode: '', borrowerId: '' });
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not issue book.');
    }
  };

  const handleBulkTextbooks = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ issued: LoanRecord[]; skippedAlreadyHolding: number; shortfall: number }>(
        `/v1/library/schools/${schoolId}/textbooks/bulk-issue`,
        {
          method: 'POST',
          body: JSON.stringify({ classSectionId: bulkClassId, titleId: bulkTitleId, dueDate: bulkDueDate }),
        }
      );
      notify(
        'success',
        `Issued ${res.issued.length} textbook(s). Skipped: ${res.skippedAlreadyHolding}, shortfall: ${res.shortfall}.`
      );
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Bulk textbook issuance failed.');
    }
  };

  const handleDownloadIssuanceSheet = async () => {
    if (!bulkClassId) {
      notify('error', 'Select a class section first.');
      return;
    }
    try {
      const { blob, filename } = await apiFetchBlob(`/v1/library/schools/${schoolId}/textbooks/issuance-sheet.pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classSectionId: bulkClassId, titleId: bulkTitleId || undefined }),
      });
      downloadBlob(blob, filename ?? 'textbook-issuance-sheet.pdf');
      notify('success', 'Issuance sheet PDF downloaded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not export issuance sheet.');
    }
  };

  const handleSavePolicies = async () => {
    try {
      await apiFetch(`/v1/library/schools/${schoolId}/policies`, {
        method: 'PUT',
        body: JSON.stringify({
          policies: policies.map((p) => ({
            borrowerType: p.borrowerType,
            maxActiveLoans: Number(p.maxActiveLoans),
            loanDurationDays: Number(p.loanDurationDays),
            maxRenewals: Number(p.maxRenewals),
            gracePeriodDays: Number(p.gracePeriodDays),
            dailyOverdueFineCents: Number(p.dailyOverdueFineCents),
            maxFineCents: Number(p.maxFineCents),
          })),
        }),
      });
      notify('success', 'Borrow policies saved.');
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save policies.');
    }
  };

  const handleCheckClearance = async () => {
    if (!clearanceTargetId) return;
    try {
      const res = await apiFetch<{ clearance: ClearanceResult }>(
        `/v1/library/schools/${schoolId}/clearance/student/${clearanceTargetId}`
      );
      setClearanceResult(res.clearance);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not check clearance.');
    }
  };

  return (
    <AppShell title="Library Management" breadcrumb="Operations / Library">
      <div className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          CBC / 8-4-4 catalog, barcode labels, rapid circulation, bulk termly textbooks, reservations, and clearance.
        </p>
        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Catalog titles', value: titles.length, icon: BookOpen },
            { label: 'Physical copies', value: copies.length, icon: Layers },
            { label: 'Active loans', value: activeLoansCount, icon: BookMarked },
            { label: 'Overdue loans', value: overdueLoansCount, icon: AlertTriangle, warn: overdueLoansCount > 0 },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
                <p
                  className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
                    stat.warn ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
              <stat.icon className={`h-5 w-5 ${stat.warn ? 'text-amber-600' : 'text-slate-400'}`} />
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'catalog', label: 'Catalog & Copies' },
              { id: 'circulation', label: `Circulation (${activeLoansCount})` },
              { id: 'textbooks', label: 'Termly Textbooks' },
              { id: 'reservations', label: `Reservations (${reservations.filter((r) => r.status === 'WAITING' || r.status === 'READY_FOR_PICKUP').length})` },
              { id: 'policies', label: 'Policies & Clearance' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as LibraryTab)}
                className={`h-10 px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                  currentTab === t.id
                    ? 'border-[#228B22] text-[#228B22]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pb-1.5">
            {currentTab === 'catalog' && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadBarcodeLabels}
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="h-4 w-4" /> Barcode PDF
                </button>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setShowTitleModal(true)}
                    className="h-9 px-3 rounded-lg bg-[#228B22] text-white text-sm font-medium inline-flex items-center gap-1.5"
                  >
                    <Plus className="h-4 w-4" /> Add title
                  </button>
                )}
              </>
            )}
            {currentTab === 'circulation' && canCirculate && (
              <button
                type="button"
                onClick={() => setShowIssueModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> Issue book
              </button>
            )}
            {currentTab === 'reservations' && canCirculate && (
              <button
                type="button"
                onClick={() => setShowResModal(true)}
                className="h-9 px-3 rounded-lg bg-[#228B22] text-white text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" /> New reservation
              </button>
            )}
          </div>
        </div>

        {/* Catalog Tab */}
        {currentTab === 'catalog' && (
          <div className="space-y-4">
            <div className="relative max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <input
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search title, author, subject, or grade..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">Title & author</th>
                    <th className="py-3 px-4 font-medium">Curriculum / grade</th>
                    <th className="py-3 px-4 font-medium">Shelf</th>
                    <th className="py-3 px-4 font-medium text-right">Replacement</th>
                    <th className="py-3 px-4 font-medium text-right">Available / total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTitles.map((t) => (
                    <tr key={t.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{t.title}</div>
                        <div className="text-xs text-slate-500">{t.author} {t.isbn ? `· ISBN ${t.isbn}` : ''}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {t.curriculum} · {t.subject ?? t.category} {t.gradeLevel ? `· ${t.gradeLevel}` : ''}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">{t.shelfLocation ?? '—'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatKes(t.replacementCostCents)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className="font-semibold text-[#228B22]">{t.availableCopies}</span>
                        <span className="text-slate-400"> / {t.totalCopies}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Circulation Tab */}
        {currentTab === 'circulation' && (
          <div className="space-y-4">
            {canCirculate && (
              <form
                onSubmit={handleScanReturn}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3"
              >
                <ScanBarcode className="h-5 w-5 text-[#228B22]" />
                <input
                  value={scanBarcodeInput}
                  onChange={(e) => setScanBarcodeInput(e.target.value)}
                  placeholder="Scan barcode or enter accession number (e.g. LIB-2027-0001) to return..."
                  className="flex-1 min-w-[240px] h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
                <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                  Scan return
                </button>
              </form>
            )}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">Book / accession</th>
                    <th className="py-3 px-4 font-medium">Borrower</th>
                    <th className="py-3 px-4 font-medium">Due date</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Fine</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loans.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">{l.titleName}</div>
                        <div className="font-mono text-xs text-slate-500">{l.accessionNumber} · {l.barcode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900 dark:text-white">{l.borrowerName}</div>
                        <div className="font-mono text-xs text-slate-500">{l.borrowerIdentifier} · {l.loanType}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">{l.dueDate}</td>
                      <td className="py-3 px-4 text-xs font-medium">
                        <span className={l.status === 'OVERDUE' || l.status === 'LOST' ? 'text-amber-600' : l.status === 'RETURNED' ? 'text-slate-500' : 'text-[#228B22]'}>
                          {l.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        {formatKes(Math.max(0, l.fineAssessedCents - l.fineWaivedCents))}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {(l.status === 'ACTIVE' || l.status === 'OVERDUE') && canCirculate && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiFetch(`/v1/library/schools/${schoolId}/loans/${l.id}/renew`, { method: 'POST' });
                                  notify('success', 'Loan renewed.');
                                  await loadAll();
                                } catch (err) {
                                  notify('error', err instanceof Error ? err.message : 'Cannot renew.');
                                }
                              }}
                              className="h-8 px-2.5 rounded border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-1"
                            >
                              <RefreshCw className="h-3 w-3" /> Renew
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/v1/library/schools/${schoolId}/loans/${l.id}/mark-lost`, {
                                      method: 'POST',
                                      body: JSON.stringify({}),
                                    });
                                    notify('success', 'Marked lost and billed for replacement.');
                                    await loadAll();
                                  } catch (err) {
                                    notify('error', err instanceof Error ? err.message : 'Failed.');
                                  }
                                }}
                                className="h-8 px-2.5 rounded border border-amber-300 text-xs text-amber-700 dark:text-amber-400"
                              >
                                Mark lost
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Termly Textbooks Bulk Allocation */}
        {currentTab === 'textbooks' && (
          <form
            onSubmit={handleBulkTextbooks}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-w-2xl"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Bulk class textbook issuance</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Assigns available copies of a subject textbook to learners in a class stream and exports a printable sign-off sheet PDF.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Class / stream</span>
                <select required value={bulkClassId} onChange={(e) => setBulkClassId(e.target.value)} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select class</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Textbook title</span>
                <select required value={bulkTitleId} onChange={(e) => setBulkTitleId(e.target.value)} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select title</option>
                  {titles.filter((t) => t.category === 'TEXTBOOK').map((t) => (
                    <option key={t.id} value={t.id}>{t.title} ({t.availableCopies} avail)</option>
                  ))}
                </select>
              </label>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <label htmlFor="lib-bulk-due-date" className="block">Term return due date</label>
                <DatePicker
                  id="lib-bulk-due-date"
                  size="lg"
                  required
                  value={bulkDueDate}
                  onChange={setBulkDueDate}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {canCirculate && (
                <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                  Issue to class
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadIssuanceSheet}
                className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Download className="h-4 w-4" /> Export issuance sheet PDF
              </button>
            </div>
          </form>
        )}

        {/* Reservations Tab */}
        {currentTab === 'reservations' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Queue #</th>
                  <th className="py-3 px-4 font-medium">Title</th>
                  <th className="py-3 px-4 font-medium">Borrower</th>
                  <th className="py-3 px-4 font-medium">Held copy</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reservations.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500">{r.queuePosition}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{r.titleName}</td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{r.borrowerName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{r.reservedAccessionNumber ?? '—'}</td>
                    <td className="py-3 px-4 text-xs font-medium text-[#228B22]">{r.status.replace(/_/g, ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Policies & Clearance Tab */}
        {currentTab === 'policies' && (
          <div className="space-y-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Borrow & overdue fine policies</h3>
                {canManage && (
                  <button type="button" onClick={handleSavePolicies} className="h-9 px-3 rounded-lg bg-[#228B22] text-white text-xs font-medium">
                    Save policies
                  </button>
                )}
              </div>
              <table className="w-full text-sm text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Borrower type</th>
                    <th className="py-2.5 px-4 font-medium">Max loans</th>
                    <th className="py-2.5 px-4 font-medium">Loan days</th>
                    <th className="py-2.5 px-4 font-medium">Grace days</th>
                    <th className="py-2.5 px-4 font-medium">Daily fine (KES)</th>
                    <th className="py-2.5 px-4 font-medium">Max cap (KES)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {policies.map((p, idx) => (
                    <tr key={p.borrowerType}>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{p.borrowerType.replace(/_/g, ' ')}</td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          className="w-20 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                          value={p.maxActiveLoans}
                          onChange={(e) => setPolicies((prev) => prev.map((x, i) => i === idx ? { ...x, maxActiveLoans: Number(e.target.value) } : x))}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          className="w-20 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                          value={p.loanDurationDays}
                          onChange={(e) => setPolicies((prev) => prev.map((x, i) => i === idx ? { ...x, loanDurationDays: Number(e.target.value) } : x))}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          className="w-20 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                          value={p.gracePeriodDays}
                          onChange={(e) => setPolicies((prev) => prev.map((x, i) => i === idx ? { ...x, gracePeriodDays: Number(e.target.value) } : x))}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          className="w-24 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                          value={p.dailyOverdueFineCents / 100}
                          onChange={(e) => setPolicies((prev) => prev.map((x, i) => i === idx ? { ...x, dailyOverdueFineCents: Math.round(Number(e.target.value) * 100) } : x))}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="number"
                          className="w-24 h-9 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs"
                          value={p.maxFineCents / 100}
                          onChange={(e) => setPolicies((prev) => prev.map((x, i) => i === idx ? { ...x, maxFineCents: Math.round(Number(e.target.value) * 100) } : x))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 max-w-xl">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#228B22]" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Student exit clearance check</h3>
              </div>
              <div className="flex gap-2">
                <select value={clearanceTargetId} onChange={(e) => setClearanceTargetId(e.target.value)} className="flex-1 h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select student...</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}
                </select>
                <button type="button" onClick={handleCheckClearance} className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">
                  Check
                </button>
              </div>
              {clearanceResult && (
                <div className="text-xs pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <span className={clearanceResult.isCleared ? 'text-[#228B22] font-semibold' : 'text-amber-600 font-semibold'}>
                    {clearanceResult.isCleared ? 'CLEARED FOR EXIT' : 'CLEARANCE BLOCKED'}
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    Active: {clearanceResult.activeLoansCount} · Lost: {clearanceResult.lostLoansCount} · Fines: {formatKes(clearanceResult.outstandingFineCents)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add Title Modal */}
      {showTitleModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTitle} className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Add catalog title</h3>
              <button type="button" onClick={() => setShowTitleModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Title</span>
                <input required value={titleForm.title} onChange={(e) => setTitleForm((p) => ({ ...p, title: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
              <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Author / publisher</span>
                <input required value={titleForm.author} onChange={(e) => setTitleForm((p) => ({ ...p, author: e.target.value }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Category</span>
                <select value={titleForm.category} onChange={(e) => setTitleForm((p) => ({ ...p, category: e.target.value as TitleRecord['category'] }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="TEXTBOOK">Textbook</option>
                  <option value="STORYBOOK">Storybook</option>
                  <option value="REFERENCE">Reference</option>
                  <option value="PERIODICAL">Periodical</option>
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Curriculum</span>
                <select value={titleForm.curriculum} onChange={(e) => setTitleForm((p) => ({ ...p, curriculum: e.target.value as TitleRecord['curriculum'] }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="CBC">CBC</option>
                  <option value="8-4-4">8-4-4</option>
                  <option value="IGCSE">IGCSE</option>
                  <option value="GENERAL">General</option>
                </select>
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Replacement cost (KES)</span>
                <input required type="number" min={0} value={titleForm.replacementCostKes} onChange={(e) => setTitleForm((p) => ({ ...p, replacementCostKes: Number(e.target.value) }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
              <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Initial physical copies</span>
                <input required type="number" min={0} max={100} value={titleForm.initialCopies} onChange={(e) => setTitleForm((p) => ({ ...p, initialCopies: Number(e.target.value) }))} className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm" />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTitleModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Save title</button>
            </div>
          </form>
        </div>
      )}

      {/* Issue Loan Modal */}
      {showIssueModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={handleIssueLoan} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Issue library book</h3>
              <button type="button" onClick={() => setShowIssueModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Copy barcode / accession</span>
                <select required value={issueForm.barcode} onChange={(e) => setIssueForm((p) => ({ ...p, barcode: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs">
                  <option value="">Select available copy...</option>
                  {copies.filter((c) => c.status === 'AVAILABLE' || c.status === 'RESERVED').map((c) => (
                    <option key={c.id} value={c.accessionNumber}>{c.accessionNumber} — {c.title}</option>
                  ))}
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Borrower type</span>
                <select value={issueForm.borrowerType} onChange={(e) => setIssueForm((p) => ({ ...p, borrowerType: e.target.value as LoanRecord['borrowerType'], borrowerId: '' }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="STUDENT">Student</option>
                  <option value="TEACHER">Teacher</option>
                  <option value="NON_TEACHING_STAFF">Non-teaching staff</option>
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Borrower</span>
                <select required value={issueForm.borrowerId} onChange={(e) => setIssueForm((p) => ({ ...p, borrowerId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select borrower...</option>
                  {issueForm.borrowerType === 'STUDENT'
                    ? students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)
                    : staff.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowIssueModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Issue book</button>
            </div>
          </form>
        </div>
      )}

      {/* New Reservation Modal */}
      {showResModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch(`/v1/library/schools/${schoolId}/reservations`, { method: 'POST', body: JSON.stringify(resForm) });
              notify('success', 'Added to FIFO reservation queue.');
              setShowResModal(false);
              await loadAll();
            } catch (err) {
              notify('error', err instanceof Error ? err.message : 'Reservation failed.');
            }
          }} className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Reserve title</h3>
              <button type="button" onClick={() => setShowResModal(false)} className="text-slate-400"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-3">
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Title</span>
                <select required value={resForm.titleId} onChange={(e) => setResForm((p) => ({ ...p, titleId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select title...</option>
                  {titles.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
              <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>Student</span>
                <select required value={resForm.borrowerId} onChange={(e) => setResForm((p) => ({ ...p, borrowerId: e.target.value }))} className="w-full h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm">
                  <option value="">Select student...</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.admissionNumber})</option>)}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowResModal(false)} className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm">Cancel</button>
              <button type="submit" className="h-10 px-4 rounded-lg bg-[#228B22] text-white text-sm font-medium">Join queue</button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
