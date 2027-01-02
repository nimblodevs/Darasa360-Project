import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  GitCompare,
  KeyRound,
  Minus,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  PERMISSION_RESOURCE_LABELS,
  type PermissionRecord,
  type RoleWithPermissions,
} from '@shared/types.ts';
import { FormModal } from './FormModal.tsx';

function formatResourceLabel(resource: string): string {
  return (
    PERMISSION_RESOURCE_LABELS[resource] ??
    resource.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

function getEffectiveScope(role: RoleWithPermissions): string {
  return role.key === 'platform_admin' ? 'PLATFORM' : role.scopeDefault;
}

function getRoleTypeLabel(role: RoleWithPermissions): string {
  if (!role.isSystem) return 'Custom';
  return role.isCustomized ? 'System · Customized' : 'System default';
}

interface RoleDetailModalProps {
  role: RoleWithPermissions | null;
  permissionsCatalog: PermissionRecord[];
  canManageRoles: boolean;
  hasOrgContext: boolean;
  onClose: () => void;
  onManagePermissions: (role: RoleWithPermissions) => void;
  onViewAssignedUsers: (role: RoleWithPermissions) => void;
  onCompare: (role: RoleWithPermissions) => void;
  onDuplicate: (role: RoleWithPermissions) => void;
  onEdit: (role: RoleWithPermissions) => void;
  onResetDefaults: (role: RoleWithPermissions) => void;
  onDelete: (role: RoleWithPermissions) => void;
}

export function RoleDetailModal({
  role,
  permissionsCatalog,
  canManageRoles,
  hasOrgContext,
  onClose,
  onManagePermissions,
  onViewAssignedUsers,
  onCompare,
  onDuplicate,
  onEdit,
  onResetDefaults,
  onDelete,
}: RoleDetailModalProps) {
  const [permQuery, setPermQuery] = useState('');

  useEffect(() => {
    setPermQuery('');
  }, [role?.id]);

  const catalogByKey = useMemo(
    () => new Map(permissionsCatalog.map((p) => [p.key, p])),
    [permissionsCatalog]
  );

  const groupedPermissions = useMemo(() => {
    if (!role) return [];
    const q = permQuery.trim().toLowerCase();
    const groups = new Map<string, PermissionRecord[]>();
    for (const key of role.permissions) {
      const record = catalogByKey.get(key) ?? {
        id: key,
        key,
        resource: key.split('.')[0] || 'general',
        action: key.split('.').slice(1).join('.') || 'access',
        description: '',
      };
      if (q) {
        const haystack = `${record.key} ${record.resource} ${record.description ?? ''}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      const list = groups.get(record.resource) ?? [];
      list.push(record);
      groups.set(record.resource, list);
    }
    return Array.from(groups.entries())
      .map(([resource, items]) => ({
        resource,
        label: formatResourceLabel(resource),
        items: items.sort((a, b) => a.key.localeCompare(b.key)),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [role, catalogByKey, permQuery]);

  if (!role) return null;

  const totalCatalog = permissionsCatalog.length;
  const coveragePct = totalCatalog > 0 ? Math.round((role.permissions.length / totalCatalog) * 100) : 0;
  const canModifyOrgRole = canManageRoles && hasOrgContext;

  return (
    <FormModal
      open={Boolean(role)}
      title={role.name}
      subtitle={`${getRoleTypeLabel(role)} · ${getEffectiveScope(role)} scope`}
      maxWidthClass="max-w-3xl"
      onClose={onClose}
    >
      <div className="space-y-5">
        {/* Role overview strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Role key</p>
            <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {role.key}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Type</p>
            <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {getRoleTypeLabel(role)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Assigned</p>
            <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {role.assignedCount ?? 0} {(role.assignedCount ?? 0) === 1 ? 'member' : 'members'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Coverage</p>
            <p className="mt-1 font-mono text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
              {role.permissions.length} / {totalCatalog} ({coveragePct}%)
            </p>
          </div>
        </div>

        {/* Description & coverage bar */}
        <div className="space-y-2">
          {role.description ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">{role.description}</p>
          ) : (
            <p className="text-xs italic text-slate-400 dark:text-slate-500">
              No description provided for this role.
            </p>
          )}
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#228B22] transition-all"
              style={{ width: `${Math.min(100, coveragePct)}%` }}
            />
          </div>
        </div>

        {/* Quick secondary action strip */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onViewAssignedUsers(role)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Assigned users</span>
          </button>
          <button
            type="button"
            onClick={() => onCompare(role)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Compare</span>
          </button>
          {canModifyOrgRole && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDuplicate(role);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Duplicate</span>
            </button>
          )}
          {canModifyOrgRole && !role.isSystem && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(role);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit details</span>
            </button>
          )}
          {canModifyOrgRole && role.isSystem && role.isCustomized && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onResetDefaults(role);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset defaults</span>
            </button>
          )}
          {canModifyOrgRole && !role.isSystem && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(role);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
        </div>

        {/* Grouped permissions list */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Granted Permissions ({role.permissions.length})
            </h4>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={permQuery}
                onChange={(e) => setPermQuery(e.target.value)}
                placeholder="Filter permissions…"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
              />
            </div>
          </div>

          {groupedPermissions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {role.permissions.length === 0
                ? 'This role has no permissions assigned yet.'
                : 'No permissions match your filter.'}
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto pr-1 space-y-3">
              {groupedPermissions.map((group) => (
                <div
                  key={group.resource}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {group.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {group.items.map((perm) => (
                      <div key={perm.key} className="px-3 py-2 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                            {perm.key}
                          </p>
                          {perm.description && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {perm.description}
                            </p>
                          )}
                        </div>
                        <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => onManagePermissions(role)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] px-4 py-2 text-xs font-semibold text-white transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Manage permissions</span>
          </button>
        </div>
      </div>
    </FormModal>
  );
}

interface RoleCompareModalProps {
  open: boolean;
  roles: RoleWithPermissions[];
  permissionsCatalog: PermissionRecord[];
  initialRoleAId?: string | null;
  onClose: () => void;
}

type DiffFilter = 'DIFF' | 'ONLY_A' | 'ONLY_B' | 'SHARED';

export function RoleCompareModal({
  open,
  roles,
  permissionsCatalog,
  initialRoleAId = null,
  onClose,
}: RoleCompareModalProps) {
  const [roleAId, setRoleAId] = useState('');
  const [roleBId, setRoleBId] = useState('');
  const [diffFilter, setDiffFilter] = useState<DiffFilter>('DIFF');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open || roles.length === 0) return;
    const first =
      (initialRoleAId && roles.find((r) => r.id === initialRoleAId)?.id) || roles[0].id;
    const second = roles.find((r) => r.id !== first)?.id ?? first;
    setRoleAId(first);
    setRoleBId(second);
    setDiffFilter('DIFF');
    setQuery('');
  }, [open, roles, initialRoleAId]);

  const roleA = useMemo(() => roles.find((r) => r.id === roleAId) ?? null, [roles, roleAId]);
  const roleB = useMemo(() => roles.find((r) => r.id === roleBId) ?? null, [roles, roleBId]);

  const stats = useMemo(() => {
    if (!roleA || !roleB) return { shared: 0, onlyA: 0, onlyB: 0 };
    const setA = new Set(roleA.permissions);
    const setB = new Set(roleB.permissions);
    let shared = 0;
    let onlyA = 0;
    let onlyB = 0;
    for (const k of setA) {
      if (setB.has(k)) shared += 1;
      else onlyA += 1;
    }
    for (const k of setB) {
      if (!setA.has(k)) onlyB += 1;
    }
    return { shared, onlyA, onlyB };
  }, [roleA, roleB]);

  const rows = useMemo(() => {
    if (!roleA || !roleB) return [];
    const setA = new Set(roleA.permissions);
    const setB = new Set(roleB.permissions);
    const catalogByKey = new Map(permissionsCatalog.map((p) => [p.key, p]));
    const allKeys = Array.from(new Set([...roleA.permissions, ...roleB.permissions])).sort();
    const q = query.trim().toLowerCase();

    return allKeys
      .map((key) => {
        const inA = setA.has(key);
        const inB = setB.has(key);
        const rec = catalogByKey.get(key);
        const resource = rec?.resource ?? (key.split('.')[0] || 'general');
        return {
          key,
          resourceLabel: formatResourceLabel(resource),
          description: rec?.description ?? '',
          inA,
          inB,
        };
      })
      .filter((item) => {
        if (diffFilter === 'DIFF' && item.inA === item.inB) return false;
        if (diffFilter === 'ONLY_A' && !(item.inA && !item.inB)) return false;
        if (diffFilter === 'ONLY_B' && !(!item.inA && item.inB)) return false;
        if (diffFilter === 'SHARED' && !(item.inA && item.inB)) return false;
        if (q) {
          return `${item.key} ${item.resourceLabel} ${item.description}`.toLowerCase().includes(q);
        }
        return true;
      });
  }, [roleA, roleB, permissionsCatalog, diffFilter, query]);

  return (
    <FormModal
      open={open}
      title="Compare Roles"
      subtitle="Side-by-side permission comparison across any two roles."
      maxWidthClass="max-w-4xl"
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Role A
            </label>
            <select
              value={roleAId}
              onChange={(e) => setRoleAId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.permissions.length})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              setRoleAId(roleBId);
              setRoleBId(roleAId);
            }}
            title="Swap roles"
            aria-label="Swap roles"
            className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Role B
            </label>
            <select
              value={roleBId}
              onChange={(e) => setRoleBId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.permissions.length})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary counts */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Shared</p>
            <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {stats.shared}
            </p>
          </div>
          <div className="rounded-lg border border-[#228B22]/30 dark:border-[#228B22]/40 bg-[#228B22]/5 dark:bg-[#228B22]/10 px-3 py-2">
            <p className="text-[11px] text-[#1B6E1B] dark:text-[#4ade80] truncate">
              Only in {roleA?.name ?? 'A'}
            </p>
            <p className="font-mono text-sm font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
              {stats.onlyA}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2">
            <p className="text-[11px] text-amber-800 dark:text-amber-300 truncate">
              Only in {roleB?.name ?? 'B'}
            </p>
            <p className="font-mono text-sm font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
              {stats.onlyB}
            </p>
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
            {(
              [
                { id: 'DIFF', label: `Differences (${stats.onlyA + stats.onlyB})` },
                { id: 'ONLY_A', label: `Only A (${stats.onlyA})` },
                { id: 'ONLY_B', label: `Only B (${stats.onlyB})` },
                { id: 'SHARED', label: `Shared (${stats.shared})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDiffFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  diffFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-[#1B6E1B] dark:text-[#4ade80] shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter permissions…"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
            />
          </div>
        </div>

        {/* Comparison table */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="max-h-80 overflow-y-auto">
            {rows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                {stats.onlyA === 0 && stats.onlyB === 0 && diffFilter === 'DIFF'
                  ? 'Both roles have identical permissions.'
                  : 'No permissions match this filter.'}
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300">
                      Permission
                    </th>
                    <th className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 w-32 text-center truncate">
                      {roleA?.name ?? 'Role A'}
                    </th>
                    <th className="px-3 py-2 font-semibold text-slate-600 dark:text-slate-300 w-32 text-center truncate">
                      {roleB?.name ?? 'Role B'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                            {row.key}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            {row.resourceLabel}
                          </span>
                        </div>
                        {row.description && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {row.description}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {row.inA ? (
                          <Check className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] mx-auto" />
                        ) : (
                          <Minus className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 mx-auto" />
                        )}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {row.inB ? (
                          <Check className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] mx-auto" />
                        ) : (
                          <Minus className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 mx-auto" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </FormModal>
  );
}
