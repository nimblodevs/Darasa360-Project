import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronRight,
  GraduationCap,
  Mail,
  Phone,
  Plus,
  Users,
} from 'lucide-react';
import type { GuardianStats, GuardianSummary } from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable, type ColumnDef } from '../components/DataTable.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PAGE_HEADER_PRIMARY_BTN, PageHeader } from '../components/PageHeader.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type GuardianFilter = 'all' | 'multi_child' | 'cross_school' | 'with_account' | 'no_account';

interface GuardianSchoolOption {
  id: string;
  name: string;
  organizationId: string;
  code: string;
}

const FILTER_OPTIONS: Array<{ value: GuardianFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'multi_child', label: 'Multi-child' },
  { value: 'cross_school', label: 'Cross-school' },
  { value: 'with_account', label: 'Has account' },
  { value: 'no_account', label: 'No account' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function GuardiansPage() {
  const { user, activeContext, hasPermission } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const canCreate = isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.manage'));
  const canViewGuardianDetails =
    isPlatformAdmin || Boolean(activeContext && hasPermission('guardian.read'));

  const [guardians, setGuardians] = useState<GuardianSummary[]>([]);
  const [schools, setSchools] = useState<GuardianSchoolOption[]>([]);
  const [stats, setStats] = useState<GuardianStats>({
    total: 0,
    multiChild: 0,
    crossSchool: 0,
    totalStudentLinks: 0,
    withAccount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<GuardianFilter>('all');
  const [schoolId, setSchoolId] = useState<string>('ALL');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadGuardians = useCallback(
    async (isRefresh = false) => {
      if (isRefresh || hasLoadedRef.current) setRefreshing(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams();
        if (debouncedSearch) params.set('search', debouncedSearch);
        if (schoolId !== 'ALL') params.set('schoolId', schoolId);
        if (filter !== 'all') params.set('filter', filter);
        params.set('limit', '200');
        params.set('offset', '0');

        const res = await apiFetch<{
          items: GuardianSummary[];
          total: number;
          stats: GuardianStats;
          schools: GuardianSchoolOption[];
        }>(`/guardians?${params.toString()}`);

        setGuardians(res.items ?? []);
        setStats(
          res.stats ?? {
            total: 0,
            multiChild: 0,
            crossSchool: 0,
            totalStudentLinks: 0,
            withAccount: 0,
          }
        );
        setSchools(res.schools ?? []);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load parents & guardians.');
      } finally {
        hasLoadedRef.current = true;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [debouncedSearch, schoolId, filter, notify]
  );

  useEffect(() => {
    void loadGuardians(false);
  }, [loadGuardians]);

  const hasActiveFilters = Boolean(search.trim()) || filter !== 'all' || schoolId !== 'ALL';

  const handleResetFilters = useCallback(() => {
    setSearch('');
    setDebouncedSearch('');
    setFilter('all');
    setSchoolId('ALL');
  }, []);

  const columns: ColumnDef<GuardianSummary>[] = useMemo(
    () => [
      {
        key: 'fullName',
        header: 'Parent / Guardian',
        sticky: true,
        sortable: true,
        sortValue: (row) => row.fullName,
        exportHeader: 'Full Name',
        exportValue: (row) => row.fullName,
        className: 'min-w-[220px] max-w-[280px]',
        render: (row) => (
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-bold inline-flex items-center justify-center shrink-0"
            >
              {getInitials(row.fullName)}
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                {row.fullName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                {row.occupation || 'Parent / Guardian'}
              </p>
            </div>
          </div>
        ),
      },
      {
        key: 'contact',
        header: 'Contact',
        sortable: true,
        sortValue: (row) => row.phone,
        exportHeader: 'Contact',
        exportValue: (row) => (row.email ? `${row.phone} · ${row.email}` : row.phone),
        className: 'min-w-[190px] max-w-[240px]',
        render: (row) => (
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200">
              <Phone className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{row.phone}</span>
              {row.phoneVerifiedAt && (
                <VerifiedBadgeIcon
                  label="Verified phone"
                  verifiedAt={row.phoneVerifiedAt}
                  className="w-3.5 h-3.5 shrink-0"
                />
              )}
            </div>
            {row.email ? (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <Mail className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{row.email}</span>
                {row.emailVerifiedAt && (
                  <VerifiedBadgeIcon
                    label="Verified email"
                    verifiedAt={row.emailVerifiedAt}
                    className="w-3.5 h-3.5 shrink-0"
                  />
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 dark:text-slate-500">No email recorded</p>
            )}
          </div>
        ),
      },
      {
        key: 'students',
        header: 'Linked students',
        sortable: true,
        sortValue: (row) => row.studentCount,
        exportHeader: 'Linked Students',
        exportValue: (row) => row.linkedStudents.map((s) => s.fullName).join(', '),
        className: 'min-w-[190px] max-w-[260px]',
        render: (row) => {
          if (row.linkedStudents.length === 0) {
            return (
              <span className="text-xs text-slate-400 dark:text-slate-500">None linked</span>
            );
          }
          const preview = row.linkedStudents.slice(0, 2);
          const extra = row.linkedStudents.length - preview.length;
          return (
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums leading-tight">
                {row.studentCount} {row.studentCount === 1 ? 'student' : 'students'}
                {row.isCrossSchool && (
                  <span className="ml-1.5 font-normal text-[#1B6E1B] dark:text-[#4ade80]">
                    · Cross-school
                  </span>
                )}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                {preview.map((s) => s.fullName).join(', ')}
                {extra > 0 ? ` +${extra} more` : ''}
              </p>
            </div>
          );
        },
      },
      {
        key: 'schools',
        header: 'Schools',
        sortable: true,
        sortValue: (row) => row.schoolCount,
        exportHeader: 'Schools',
        exportValue: (row) => row.schoolNames.join(', '),
        className: 'min-w-[160px] max-w-[220px]',
        render: (row) => (
          <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 min-w-0">
            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {row.schoolNames.length === 0
                ? row.schoolName
                : row.schoolNames.length === 1
                  ? row.schoolNames[0]
                  : `${row.schoolNames[0]} +${row.schoolNames.length - 1}`}
            </span>
          </div>
        ),
      },
      {
        key: 'account',
        header: 'User account',
        sortable: true,
        sortValue: (row) => (row.account ? 1 : 0),
        exportHeader: 'Account Status',
        exportValue: (row) => (row.account ? `Linked (${row.account.email})` : 'Not created'),
        className: 'min-w-[130px] whitespace-nowrap',
        render: (row) =>
          row.account ? (
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[140px]">
                {row.account.userCode || 'Linked'}
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">Not created</span>
          ),
      },
      ...(canViewGuardianDetails
        ? [
            {
              key: 'actions',
              header: '',
              align: 'right' as const,
              exportable: false,
              className: 'w-10',
              render: () => (
                <ChevronRight
                  className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 transition-colors ml-auto"
                  aria-hidden="true"
                />
              ),
            },
          ]
        : []),
    ],
    [canViewGuardianDetails]
  );

  return (
    <AppShell
      title="Parents & Guardians"
      breadcrumb="Students / Parents & Guardians"
    >
      <div className="space-y-6">
        <PageHeader
          icon={Users}
          title="Parents & Guardians"
          subtitle="Manage family contacts, cross-school student links, and guardian portal access."
          meta={[
            `${stats.total} ${stats.total === 1 ? 'guardian' : 'guardians'}`,
            `${stats.totalStudentLinks} linked ${stats.totalStudentLinks === 1 ? 'student' : 'students'}`,
            `${schools.length} ${schools.length === 1 ? 'school' : 'schools'} in scope`,
          ]}
          actions={
            canCreate ? (
              <button
                type="button"
                onClick={() => navigate('/app/guardians/new')}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Plus className="w-4 h-4" />
                <span>Add parent / guardian</span>
              </button>
            ) : undefined
          }
          footer={
            <InfoCardStrip
              embedded
              loading={loading}
              items={[
                {
                  label: 'Parents & guardians',
                  value: stats.total,
                  hint: 'Unique family profiles in scope',
                  icon: Users,
                  active: filter === 'all',
                  onClick: () => setFilter('all'),
                },
                {
                  label: 'Multi-child parents',
                  value: stats.multiChild,
                  hint: `${stats.crossSchool} spanning multiple schools`,
                  icon: GraduationCap,
                  tone: stats.multiChild > 0 ? 'positive' : 'default',
                  active: filter === 'multi_child',
                  onClick: () => setFilter('multi_child'),
                },
                {
                  label: 'Linked students',
                  value: stats.totalStudentLinks,
                  hint: 'Active student-guardian relationships',
                  icon: Building2,
                  active: filter === 'cross_school',
                  onClick: () => setFilter('cross_school'),
                },
                {
                  label: 'With user account',
                  value: stats.withAccount,
                  hint: `${Math.max(0, stats.total - stats.withAccount)} without portal login`,
                  icon: CheckCircle2,
                  tone: stats.withAccount > 0 ? 'positive' : 'default',
                  active: filter === 'with_account',
                  onClick: () => setFilter('with_account'),
                },
              ]}
            />
          }
        />

        <DataTable
          title="Guardian directory"
          description={
            canViewGuardianDetails
              ? 'Click any row to view family profile, linked students, and portal account.'
              : undefined
          }
          showCount
          countLabel="guardians"
          totalUnfilteredCount={stats.total}
          columns={columns}
          rows={guardians}
          rowKey={(row) => row.id}
          defaultSortKey="fullName"
          defaultSortDirection="asc"
          loading={loading}
          refreshing={refreshing}
          refreshingLabel="Refreshing parents & guardians…"
          onRefresh={() => void loadGuardians(true)}
          searchable
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, phone, email, student name, or admission #…"
          exportFilename="parents-guardians"
          exportTitle="Parents & Guardians"
          exportSubtitle="Family contacts, cross-school student links, and guardian portal access"
          toolbar={
            <>
              <div
                role="tablist"
                aria-label="Filter guardians"
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="tab"
                    aria-selected={filter === opt.value}
                    onClick={() => setFilter(opt.value)}
                    className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      filter === opt.value
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {schools.length > 1 && (
                <select
                  value={schoolId}
                  onChange={(e) => setSchoolId(e.target.value)}
                  aria-label="Filter by school"
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                >
                  <option value="ALL">All schools ({schools.length})</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </>
          }
          onRowClick={
            canViewGuardianDetails
              ? (row) => navigate(`/app/guardians/${encodeURIComponent(row.id)}`)
              : undefined
          }
          emptyTitle="No parents or guardians found"
          emptyDescription={
            hasActiveFilters
              ? 'Try clearing your search or filters to see more family profiles.'
              : 'Add your first parent or guardian and link one or more students across your schools.'
          }
          emptyAction={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Clear filters
              </button>
            ) : canCreate ? (
              <button
                type="button"
                onClick={() => navigate('/app/guardians/new')}
                className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Add parent / guardian</span>
              </button>
            ) : undefined
          }
        />
      </div>
    </AppShell>
  );
}
