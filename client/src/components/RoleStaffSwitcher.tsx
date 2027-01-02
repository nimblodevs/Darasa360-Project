import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export interface RolePreviewCandidate {
  staffId: string;
  userId: string;
  staffNumber: string;
  fullName: string;
  email: string;
  designation: string;
  department: string | null;
  campusId: string;
  campusName: string;
  staffEmployerType: 'BOM' | 'TSC_SECONDED';
}

interface PreviewCandidatesResponse {
  enabled: boolean;
  roleKey: string | null;
  roleName: string | null;
  candidates: RolePreviewCandidate[];
}

const ADMIN_BYPASS_ROLES = new Set(['platform_admin', 'organization_admin', 'org_admin']);

export function appendPreviewStaffQuery(
  path: string,
  viewAsStaffId: string | null | undefined
): string {
  if (!viewAsStaffId) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}viewAsStaffId=${encodeURIComponent(viewAsStaffId)}`;
}

export function useRoleStaffPreview() {
  const { user, activeContext, activeRoleKey, serverContext, previewStaffId, setPreviewStaffId } =
    useAuth();
  const [loading, setLoading] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [roleName, setRoleName] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<RolePreviewCandidate[]>([]);

  const effectiveRoleKey = (
    activeRoleKey ??
    serverContext?.roleKeys?.[0] ??
    activeContext?.roleKeys?.[0] ??
    ''
  )
    .trim()
    .toLowerCase();

  const isPrivilegedRoleOverride =
    Boolean(user?.isPlatformAdminAccount ?? user?.isPlatformAdmin) &&
    Boolean(effectiveRoleKey) &&
    !ADMIN_BYPASS_ROLES.has(effectiveRoleKey) &&
    Boolean(activeContext?.schoolId);

  const loadCandidates = useCallback(async () => {
    if (!isPrivilegedRoleOverride) {
      setEnabled(false);
      setRoleName(null);
      setCandidates([]);
      setPreviewStaffId(null);
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<PreviewCandidatesResponse>('/staff/me/preview-candidates');
      setEnabled(Boolean(res.enabled));
      setRoleName(res.roleName ?? effectiveRoleKey);
      const list = Array.isArray(res.candidates) ? res.candidates : [];
      setCandidates(list);
      if (!res.enabled || list.length === 0) {
        setPreviewStaffId(null);
      } else {
        setPreviewStaffId((prev) =>
          prev && list.some((c) => c.staffId === prev) ? prev : list[0].staffId
        );
      }
    } catch {
      setEnabled(false);
      setCandidates([]);
      setPreviewStaffId(null);
    } finally {
      setLoading(false);
    }
  }, [
    isPrivilegedRoleOverride,
    effectiveRoleKey,
    activeContext?.schoolId,
    activeContext?.campusId,
    setPreviewStaffId,
  ]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const activeCandidate = useMemo(
    () => candidates.find((c) => c.staffId === previewStaffId) ?? null,
    [candidates, previewStaffId]
  );

  // When role switcher is active with candidates, return the selected staffId once ready
  const effectiveStaffId =
    enabled && candidates.length > 0 ? (activeCandidate?.staffId ?? candidates[0].staffId) : null;

  const isPreviewReady = !isPrivilegedRoleOverride || !loading;

  return {
    isPrivilegedRoleOverride,
    enabled,
    loading,
    isPreviewReady,
    roleKey: effectiveRoleKey || null,
    roleName,
    candidates,
    selectedStaffId: effectiveStaffId,
    activeCandidate,
    setSelectedStaffId: setPreviewStaffId,
    withPreviewQuery: (path: string) => appendPreviewStaffQuery(path, effectiveStaffId),
  };
}

export function RoleStaffSwitcher({
  preview,
}: {
  preview: ReturnType<typeof useRoleStaffPreview>;
}) {
  if (!preview.isPrivilegedRoleOverride) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <Users className="h-4 w-4 text-[#1B6E1B] dark:text-[#4ade80] shrink-0 mt-0.5 sm:mt-0" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {preview.roleName ?? 'Switched Role'} Staff Preview
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {preview.loading
              ? 'Loading staff members assigned to this role…'
              : preview.candidates.length > 0
                ? 'Select any staff member with this role to view their individual records (read-only).'
                : `No active linked staff hold the ${preview.roleName ?? 'selected'} role in this school yet.`}
          </p>
        </div>
      </div>

      {preview.candidates.length > 0 && (
        <div className="flex items-center gap-2 sm:shrink-0">
          <label htmlFor="role-staff-switcher-select" className="sr-only">
            Select staff member for this role
          </label>
          <select
            id="role-staff-switcher-select"
            value={preview.selectedStaffId ?? ''}
            onChange={(e) => preview.setSelectedStaffId(e.target.value || null)}
            className="w-full sm:w-80 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 px-3 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
          >
            {preview.candidates.map((c) => (
              <option key={c.staffId} value={c.staffId}>
                {c.fullName} · {c.designation} ({c.staffNumber})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
