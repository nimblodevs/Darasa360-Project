import React, { useCallback, useEffect, useState } from 'react';
import type { CampusRecord, MembershipSummary, RoleRecord, SchoolRecord } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';
import { useRouter } from '../lib/router.tsx';

type RoleWithPerms = RoleRecord & { permissions: string[] };

export function MembershipsPage() {
  const { user, activeContext, contexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [roles, setRoles] = useState<RoleWithPerms[]>([]);
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [scope, setScope] = useState<'SCHOOL' | 'CAMPUS'>('SCHOOL');
  const [roleKey, setRoleKey] = useState('teacher');
  const [selectedCampusId, setSelectedCampusId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const tenantId = activeContext?.tenantId ?? contexts[0]?.tenantId ?? null;
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isPlatformAllMode = isPlatformAdmin && !tenantId;

  const loadBase = useCallback(async () => {
    try {
      const roleRes = await apiFetch<{ roles: RoleWithPerms[] }>(
        isPlatformAdmin ? '/platform/roles' : '/rbac/roles'
      );
      setRoles(roleRes.roles);
    } catch {
      // ignore if unauthorized
    }
    if (isPlatformAllMode) {
      try {
        const schRes = await apiFetch<{ schools: SchoolRecord[] }>('/platform/schools');
        setSchools(schRes.schools);
        setSelectedSchoolId((prev) => {
          if (prev && (prev === 'ALL' || schRes.schools.some((s) => s.id === prev))) return prev;
          return 'ALL';
        });
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
      }
      return;
    }
    if (!tenantId) return;
    try {
      const schRes = await apiFetch<{ schools: SchoolRecord[] }>(`/tenants/${tenantId}/schools`);
      setSchools(schRes.schools);
      setSelectedSchoolId((prev) => {
        if (prev && schRes.schools.some((s) => s.id === prev)) return prev;
        if (activeContext?.schoolId && schRes.schools.some((s) => s.id === activeContext.schoolId)) {
          return activeContext.schoolId;
        }
        return schRes.schools[0]?.id ?? '';
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load schools.');
    }
  }, [tenantId, activeContext?.schoolId, notify, isPlatformAdmin, isPlatformAllMode]);

  const loadSchoolData = useCallback(async () => {
    if (isPlatformAllMode && (!selectedSchoolId || selectedSchoolId === 'ALL')) {
      setLoading(true);
      try {
        const mRes = await apiFetch<{ memberships: MembershipSummary[] }>('/platform/memberships');
        setMemberships(mRes.memberships);
        setCampuses([]);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load memberships.');
        setMemberships([]);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!selectedSchoolId) {
      setMemberships([]);
      setCampuses([]);
      return;
    }
    setLoading(true);
    try {
      const [mRes, cRes] = await Promise.all([
        apiFetch<{ memberships: MembershipSummary[] }>(`/schools/${selectedSchoolId}/memberships`),
        apiFetch<{ campuses: CampusRecord[] }>(`/schools/${selectedSchoolId}/campuses`),
      ]);
      setMemberships(mRes.memberships);
      setCampuses(cRes.campuses);
      setSelectedCampusId(cRes.campuses[0]?.id ?? '');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load memberships for this school.');
      setMemberships([]);
    } finally {
      setLoading(false);
    }
  }, [selectedSchoolId, notify, isPlatformAllMode]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    void loadSchoolData();
  }, [loadSchoolData]);

  const handleAddMembership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchoolId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/schools/${selectedSchoolId}/memberships`, {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          fullName: fullName.trim() || undefined,
          scope,
          roleKey,
          campusIds: scope === 'CAMPUS' && selectedCampusId ? [selectedCampusId] : undefined,
        }),
      });
      setEmail('');
      setFullName('');
      await loadSchoolData();
      notify('success', 'Membership and role assignment recorded.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add membership.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveRole = async (membershipId: string, roleId: string) => {
    try {
      await apiFetch(`/memberships/${membershipId}/roles/${roleId}`, { method: 'DELETE' });
      await loadSchoolData();
      notify('success', 'Role removed and audited.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove role.');
    }
  };

  const selectedSchool = schools.find((s) => s.id === selectedSchoolId) ?? null;

  return (
    <AppShell
      title="Memberships"
      actions={
        isPlatformAdmin ? (
          <button
            type="button"
            onClick={() => navigate('/app/users')}
            className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Manage users &amp; change memberships
          </button>
        ) : undefined
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Assign school-wide or campus-scoped memberships and granular RBAC roles.
        </p>
        {schools.length > 0 && (
          <select
            aria-label="Select school"
            value={selectedSchoolId}
            onChange={(e) => setSelectedSchoolId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            {isPlatformAllMode && <option value="ALL">All schools (all organizations)</option>}
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        )}
      </div>

      <DataTable
        loading={loading}
        rows={memberships}
        rowKey={(m) => m.id}
        emptyTitle="No memberships yet"
        emptyDescription="Select a school and add a user membership below."
        columns={[
          {
            key: 'user',
            header: 'User',
            render: (m) => (
              <div>
                <p className="font-medium text-slate-900 dark:text-slate-100">{m.userFullName}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{m.userEmail}</p>
              </div>
            ),
          },
          {
            key: 'scope',
            header: 'Scope',
            render: (m) => (
              <span className="font-mono text-xs text-slate-600 dark:text-slate-400">
                {m.scope}
              </span>
            ),
          },
          {
            key: 'campuses',
            header: 'Assigned Branches',
            render: (m) => (
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {m.scope === 'SCHOOL'
                  ? 'All campuses'
                  : m.campuses.map((c) => c.name).join(', ') || 'Default'}
              </span>
            ),
          },
          {
            key: 'roles',
            header: 'Roles',
            render: (m) => (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {m.roles.length === 0 ? (
                  <span className="text-xs text-slate-400">None</span>
                ) : (
                  m.roles.map((r) => (
                    <span key={r.id} className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-slate-800 dark:text-slate-200">{r.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveRole(m.id, r.id)}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label={`Remove ${r.name} role`}
                      >
                        ×
                      </button>
                    </span>
                  ))
                )}
              </div>
            ),
          },
        ]}
      />

      {selectedSchoolId && selectedSchoolId !== 'ALL' && (
        <form
          onSubmit={handleAddMembership}
          className="mt-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5"
        >
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Add membership to {selectedSchool?.name ?? 'school'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@school.ac.ke"
              className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
            />
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name (optional)"
              className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
            />
            <select
              aria-label="Membership scope"
              value={scope}
              onChange={(e) => setScope(e.target.value as 'SCHOOL' | 'CAMPUS')}
              className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              <option value="SCHOOL">School-wide</option>
              <option value="CAMPUS">Campus-scoped</option>
            </select>
            <select
              aria-label="Initial role"
              value={roleKey}
              onChange={(e) => setRoleKey(e.target.value)}
              className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            >
              {roles
                .filter((r) => r.key !== 'tenant_admin' && r.key !== 'platform_admin')
                .map((r) => (
                  <option key={r.id} value={r.key}>
                    {r.name}
                  </option>
                ))}
            </select>
            {scope === 'CAMPUS' && selectedSchool?.operatingModel === 'MULTI_CAMPUS' ? (
              <select
                aria-label="Assigned campus"
                value={selectedCampusId}
                onChange={(e) => setSelectedCampusId(e.target.value)}
                className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
              >
                {submitting ? 'Saving…' : 'Add member'}
              </button>
            )}
          </div>
          {scope === 'CAMPUS' && selectedSchool?.operatingModel === 'MULTI_CAMPUS' && (
            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
              >
                {submitting ? 'Saving…' : 'Add member'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* System Role Matrix */}
      <section className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
          System Role & Permission Matrix
        </h2>
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {roles.map((r) => (
            <div key={r.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-6">
              <div className="sm:w-52 shrink-0">
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{r.name}</span>
                <span className="ml-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                  {r.scopeDefault}
                </span>
              </div>
              <p className="text-xs font-mono text-slate-600 dark:text-slate-400 leading-relaxed">
                {r.permissions.join('  ·  ')}
              </p>
            </div>
          ))}
        </div>
      </section>
    </AppShell>
  );
}
