import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  FileCode2,
  GitBranch,
  Globe,
  GraduationCap,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { SYSTEM_ROLES, type AuthorizedContext, type ScopeLevel } from '../../../shared/types.ts';

interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
  platformAdminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview', path: '/app/dashboard', icon: LayoutDashboard },
  { label: 'Academics', path: '/app/academics', icon: BookOpen, permission: 'academic.read' },
  { label: 'Students', path: '/app/students', icon: GraduationCap, permission: 'student.read' },
  { label: 'Staff', path: '/app/staff', icon: Briefcase, permission: 'staff.read' },
  { label: 'Organization', path: '/app/organization', icon: Landmark, permission: 'tenant.read' },
  { label: 'Schools', path: '/app/schools', icon: Building2 },
  { label: 'Branches', path: '/app/branches', icon: GitBranch },
  { label: 'Users & Memberships', path: '/app/users', icon: Users, permission: 'membership.read' },
  { label: 'Roles', path: '/app/roles', icon: Shield, permission: 'membership.role.assign' },
  { label: 'Permissions', path: '/app/permissions', icon: KeyRound, permission: 'membership.role.assign' },
  { label: 'Audit Logs', path: '/app/audit', icon: ScrollText, permission: 'audit.read' },
  { label: 'Isolation Tests', path: '/app/isolation', icon: ShieldCheck, platformAdminOnly: true },
  { label: 'API Docs', path: '/app/api-docs', icon: FileCode2, platformAdminOnly: true },
  { label: 'Settings', path: '/app/settings', icon: Settings },
  { label: 'Account', path: '/app/account', icon: UserCircle2 },
];

export function formatContextLabel(ctx: AuthorizedContext | null): string {
  if (!ctx) return 'No context selected';
  if (ctx.scope === 'TENANT') return ctx.tenantName;
  if (ctx.scope === 'SCHOOL') return `${ctx.schoolName ?? ctx.tenantName} · All Campuses`;
  return `${ctx.schoolName ?? ctx.tenantName} · ${ctx.campusName ?? 'Campus'}`;
}

export function formatRoleBreadcrumb(
  ctx: AuthorizedContext | null,
  roleKey: string | null | undefined
): string {
  if (!ctx) return 'Darasa360';
  if (roleKey === 'platform_admin' || roleKey === 'tenant_admin') {
    return ctx.tenantName;
  }
  if (roleKey === 'school_admin' || roleKey === 'auditor' || ctx.scope === 'SCHOOL') {
    return ctx.schoolName ?? ctx.tenantName;
  }
  if (
    roleKey === 'campus_admin' ||
    roleKey === 'teacher' ||
    roleKey === 'bursar' ||
    ctx.scope === 'CAMPUS'
  ) {
    const schoolLabel = ctx.schoolName ?? ctx.tenantName;
    return ctx.campusName ? `${schoolLabel} · ${ctx.campusName}` : schoolLabel;
  }
  return ctx.scope === 'TENANT' ? ctx.tenantName : (ctx.schoolName ?? ctx.tenantName);
}

function formatRoleLabel(roleKey: string | null | undefined): string {
  if (!roleKey) return 'Member';
  if (roleKey === 'platform_admin') return 'Platform Admin';
  if (roleKey === 'tenant_admin') return 'Organization Admin';
  if (roleKey === 'school_admin') return 'School Admin';
  if (roleKey === 'campus_admin') return 'Campus Admin';
  return roleKey
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function formatScopeLabel(scope: ScopeLevel | 'PLATFORM'): string {
  if (scope === 'PLATFORM') return 'Platform';
  if (scope === 'TENANT') return 'Organization';
  if (scope === 'SCHOOL') return 'School';
  return 'Campus';
}

export function AppShell({
  title,
  breadcrumb,
  actions,
  children,
}: {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const {
    user,
    activeContext,
    activeRoleKey,
    switchRole,
    contexts,
    switchContext,
    logout,
    theme,
    toggleTheme,
    hasPermission,
  } = useAuth();
  const { path, navigate } = useRouter();
  const { notify } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [schoolMenuOpen, setSchoolMenuOpen] = useState(false);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const switchersRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (switchersRef.current && !switchersRef.current.contains(e.target as Node)) {
        setContextMenuOpen(false);
        setSchoolMenuOpen(false);
        setBranchMenuOpen(false);
        setRoleMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenuOpen(false);
        setSchoolMenuOpen(false);
        setBranchMenuOpen(false);
        setRoleMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const [availableRoles, setAvailableRoles] = useState<
    Array<{ key: string; name: string; scopeDefault: ScopeLevel }>
  >(() =>
    SYSTEM_ROLES.map((r) => ({
      key: r.key,
      name: r.name,
      scopeDefault: r.scopeDefault,
    }))
  );

  const [platformTenants, setPlatformTenants] = useState<
    Array<{ id: string; name: string; slug: string }>
  >([]);
  const [platformSchools, setPlatformSchools] = useState<
    Array<{
      id: string;
      tenantId: string;
      name: string;
      code: string;
      operatingModel: AuthorizedContext['operatingModel'];
      tenantName: string;
    }>
  >([]);
  const [tenantSchools, setTenantSchools] = useState<
    Array<{
      id: string;
      tenantId: string;
      name: string;
      code: string;
      operatingModel: AuthorizedContext['operatingModel'];
      tenantName: string;
    }>
  >([]);
  const [schoolBranches, setSchoolBranches] = useState<
    Array<{
      id: string;
      name: string;
      code: string;
      isDefault: boolean;
    }>
  >([]);
  const [contextSearch, setContextSearch] = useState('');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [branchSearch, setBranchSearch] = useState('');

  useEffect(() => {
    if (!user?.isPlatformAdmin) {
      setPlatformTenants([]);
      setPlatformSchools([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      tenants: Array<{ id: string; name: string; slug: string }>;
      schools: Array<{
        id: string;
        tenantId: string;
        name: string;
        code: string;
        operatingModel: AuthorizedContext['operatingModel'];
        tenantName: string;
      }>;
    }>('/platform/schools')
      .then((res) => {
        if (!cancelled) {
          setPlatformTenants(Array.isArray(res.tenants) ? res.tenants : []);
          setPlatformSchools(Array.isArray(res.schools) ? res.schools : []);
        }
      })
      .catch(() => {
        // ignore if unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isPlatformAdmin, activeContext?.tenantId, activeContext?.schoolId]);

  const isPlatformAdminAccount = Boolean(user?.isPlatformAdminAccount ?? user?.isPlatformAdmin);

  useEffect(() => {
    if (!user || !isPlatformAdminAccount) return;
    let cancelled = false;
    apiFetch<{ roles: Array<{ key: string; name: string; scopeDefault: ScopeLevel }> }>(
      user.isPlatformAdmin ? '/platform/roles' : '/rbac/roles'
    )
      .then((res) => {
        if (!cancelled && Array.isArray(res.roles) && res.roles.length > 0) {
          setAvailableRoles(res.roles);
        }
      })
      .catch(() => {
        // Keep SYSTEM_ROLES fallback if roles cannot be loaded
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, user?.isPlatformAdmin, isPlatformAdminAccount, activeContext?.tenantId]);

  const currentRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? (user?.isPlatformAdmin ? 'platform_admin' : null);

  const isSchoolWideRole =
    Boolean(user?.isPlatformAdmin) ||
    currentRoleKey === 'tenant_admin' ||
    currentRoleKey === 'school_admin' ||
    currentRoleKey === 'auditor';

  useEffect(() => {
    if (user?.isPlatformAdmin || currentRoleKey !== 'tenant_admin' || !activeContext?.tenantId) {
      setTenantSchools([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      schools: Array<{
        id: string;
        name: string;
        code: string;
        operatingModel: AuthorizedContext['operatingModel'];
      }>;
    }>(`/tenants/${activeContext.tenantId}/schools`)
      .then((res) => {
        if (!cancelled) {
          const list = Array.isArray(res.schools) ? res.schools : [];
          setTenantSchools(
            list.map((s) => ({
              id: s.id,
              tenantId: activeContext.tenantId,
              name: s.name,
              code: s.code,
              operatingModel: s.operatingModel,
              tenantName: activeContext.tenantName,
            }))
          );
        }
      })
      .catch(() => {
        if (!cancelled) setTenantSchools([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isPlatformAdmin, currentRoleKey, activeContext?.tenantId, activeContext?.tenantName]);

  useEffect(() => {
    if (!isSchoolWideRole || !activeContext?.schoolId) {
      setSchoolBranches([]);
      return;
    }
    let cancelled = false;
    apiFetch<{
      campuses: Array<{
        id: string;
        name: string;
        code: string;
        isDefault: boolean;
      }>;
    }>(`/schools/${activeContext.schoolId}/campuses`)
      .then((res) => {
        if (!cancelled) {
          setSchoolBranches(Array.isArray(res.campuses) ? res.campuses : []);
        }
      })
      .catch(() => {
        if (!cancelled) setSchoolBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isSchoolWideRole, activeContext?.schoolId, activeContext?.tenantId]);

  const assignedRoleOptions = useMemo(() => {
    const entries: Array<{
      id: string;
      roleKey: string;
      label: string;
      subtitle: string;
      ctx: AuthorizedContext | null;
      isActive: boolean;
    }> = [];

    if (isPlatformAdminAccount) {
      entries.push({
        id: 'assigned:platform_admin',
        roleKey: 'platform_admin',
        label: 'Platform Admin',
        subtitle: 'Platform scope',
        ctx: null,
        isActive: currentRoleKey === 'platform_admin',
      });
      entries.push({
        id: 'assigned:platform_org_admin',
        roleKey: 'tenant_admin',
        label: 'Organization Admin',
        subtitle: activeContext?.tenantName
          ? `${activeContext.tenantName} · Organization`
          : 'All organizations · Organization',
        ctx: null,
        isActive: currentRoleKey === 'tenant_admin',
      });
    }

    for (const ctx of contexts) {
      const roles = ctx.roleKeys.length > 0 ? ctx.roleKeys : ['member'];
      for (const roleKey of roles) {
        if (isPlatformAdminAccount && roleKey === 'tenant_admin' && ctx.key === activeContext?.key) {
          continue;
        }
        entries.push({
          id: `${ctx.key}:${roleKey}`,
          roleKey,
          label: formatRoleLabel(roleKey),
          subtitle: `${ctx.schoolName ?? ctx.tenantName}${ctx.campusName ? ` · ${ctx.campusName}` : ''}`,
          ctx,
          isActive: activeContext?.key === ctx.key && currentRoleKey === roleKey,
        });
      }
    }
    return entries;
  }, [contexts, activeContext, currentRoleKey, isPlatformAdminAccount]);

  const allRoleOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{
      id: string;
      roleKey: string;
      label: string;
      subtitle: string;
      ctx: AuthorizedContext | null;
      isActive: boolean;
      isAssigned: boolean;
    }> = [];

    const addOption = (
      roleKey: string,
      label: string,
      scope: ScopeLevel | 'PLATFORM'
    ) => {
      if (seen.has(roleKey)) return;
      seen.add(roleKey);
      const isPlatform = roleKey === 'platform_admin';
      const isOrgAdmin = roleKey === 'tenant_admin';
      const matchingCtx = isPlatform
        ? null
        : isOrgAdmin && isPlatformAdminAccount
          ? null
          : contexts.find((c) => c.roleKeys.includes(roleKey)) ?? null;
      const isAssigned = isPlatform
        ? isPlatformAdminAccount
        : isOrgAdmin && isPlatformAdminAccount
          ? true
          : Boolean(matchingCtx);
      const isActive = isPlatform
        ? currentRoleKey === 'platform_admin'
        : isOrgAdmin && isPlatformAdminAccount
          ? currentRoleKey === 'tenant_admin'
          : matchingCtx
            ? activeContext?.key === matchingCtx.key && currentRoleKey === roleKey
            : currentRoleKey === roleKey;

      options.push({
        id: `all:${roleKey}`,
        roleKey,
        label,
        subtitle: `${formatScopeLabel(scope)}${isAssigned ? '' : ' · Preview'}`,
        ctx: matchingCtx,
        isActive,
        isAssigned,
      });
    };

    addOption('platform_admin', 'Platform Admin', 'PLATFORM');
    for (const r of availableRoles) {
      addOption(
        r.key,
        formatRoleLabel(r.key) || r.name,
        r.key === 'platform_admin' ? 'PLATFORM' : r.scopeDefault
      );
    }
    return options;
  }, [availableRoles, contexts, activeContext, currentRoleKey, isPlatformAdminAccount]);

  const currentRoleLabel = formatRoleLabel(currentRoleKey);

  const { canViewSchools, canViewBranches } = getSchoolsBranchAccess(
    activeContext,
    activeRoleKey,
    Boolean(user?.isPlatformAdmin)
  );

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (item.platformAdminOnly) return Boolean(user?.isPlatformAdmin);
    if (item.path === '/app/schools') return canViewSchools;
    if (item.path === '/app/branches') return canViewBranches;
    if (!item.permission) return true;
    if (user?.isPlatformAdmin) return true;
    if (!activeContext) return false;
    return hasPermission(item.permission);
  });

  const platformGroups = useMemo(() => {
    if (!user?.isPlatformAdmin) return [];
    const q = contextSearch.trim().toLowerCase();
    const schoolsByTenant = new Map<string, typeof platformSchools>();
    for (const s of platformSchools) {
      const list = schoolsByTenant.get(s.tenantId) ?? [];
      list.push(s);
      schoolsByTenant.set(s.tenantId, list);
    }

    return platformTenants
      .map((t) => {
        const tenantSchools = schoolsByTenant.get(t.id) ?? [];
        const tenantMatches = !q || t.name.toLowerCase().includes(q) || t.slug.toLowerCase().includes(q);
        const matchingSchools = tenantMatches
          ? tenantSchools
          : tenantSchools.filter(
              (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
            );
        if (!tenantMatches && matchingSchools.length === 0) return null;

        const tenantCtx: AuthorizedContext = {
          key: `TENANT:${t.id}`,
          scope: 'TENANT',
          tenantId: t.id,
          tenantName: t.name,
          schoolId: null,
          schoolName: null,
          schoolCode: null,
          operatingModel: null,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['platform_admin', 'tenant_admin'],
          permissions: [],
        };

        const schoolContexts: AuthorizedContext[] = matchingSchools.map((s) => ({
          key: `SCHOOL:${t.id}:${s.id}`,
          scope: 'SCHOOL',
          tenantId: t.id,
          tenantName: t.name,
          schoolId: s.id,
          schoolName: s.name,
          schoolCode: s.code,
          operatingModel: s.operatingModel,
          campusId: null,
          campusName: null,
          campusCode: null,
          isDefaultCampus: false,
          roleKeys: ['platform_admin', 'tenant_admin'],
          permissions: [],
        }));

        return { tenant: t, tenantCtx, schools: schoolContexts };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [user?.isPlatformAdmin, platformTenants, platformSchools, contextSearch]);

  const showContextSearch = Boolean(user?.isPlatformAdmin) && platformTenants.length >= 5;

  const platformSchoolCountByTenant = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of platformSchools) {
      counts.set(s.tenantId, (counts.get(s.tenantId) ?? 0) + 1);
    }
    return counts;
  }, [platformSchools]);

  const scopedPlatformSchools = useMemo(() => {
    if (!user?.isPlatformAdmin) return [];
    const base = activeContext?.tenantId
      ? platformSchools.filter((s) => s.tenantId === activeContext.tenantId)
      : platformSchools;
    const q = schoolSearch.trim().toLowerCase();
    const filtered = q
      ? base.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            s.tenantName.toLowerCase().includes(q)
        )
      : base;
    return filtered.map((s): AuthorizedContext => ({
      key: `SCHOOL:${s.tenantId}:${s.id}`,
      scope: 'SCHOOL',
      tenantId: s.tenantId,
      tenantName: s.tenantName,
      schoolId: s.id,
      schoolName: s.name,
      schoolCode: s.code,
      operatingModel: s.operatingModel,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
      roleKeys: ['platform_admin', 'tenant_admin'],
      permissions: [],
    }));
  }, [user?.isPlatformAdmin, platformSchools, activeContext?.tenantId, schoolSearch]);

  const totalScopedSchoolCount = useMemo(() => {
    if (!user?.isPlatformAdmin) return 0;
    return activeContext?.tenantId
      ? platformSchools.filter((s) => s.tenantId === activeContext.tenantId).length
      : platformSchools.length;
  }, [user?.isPlatformAdmin, platformSchools, activeContext?.tenantId]);

  const assignedSchoolContexts = useMemo<AuthorizedContext[]>(() => {
    if (user?.isPlatformAdmin || currentRoleKey === 'tenant_admin') return [];
    const seen = new Map<string, AuthorizedContext>();
    for (const ctx of contexts) {
      if (!ctx.schoolId) continue;
      const existing = seen.get(ctx.schoolId);
      if (!existing || (existing.scope === 'CAMPUS' && ctx.scope === 'SCHOOL')) {
        seen.set(ctx.schoolId, ctx);
      }
    }
    return Array.from(seen.values());
  }, [user?.isPlatformAdmin, currentRoleKey, contexts]);

  const assignedCampusContexts = useMemo<AuthorizedContext[]>(() => {
    if (isSchoolWideRole) return [];
    const seen = new Map<string, AuthorizedContext>();
    for (const ctx of contexts) {
      if (!ctx.campusId) continue;
      if (!seen.has(ctx.campusId)) {
        seen.set(ctx.campusId, ctx);
      }
    }
    return Array.from(seen.values());
  }, [isSchoolWideRole, contexts]);

  const schoolSwitcherMode: 'platform' | 'tenant' | 'assigned' | null = user?.isPlatformAdmin
    ? 'platform'
    : currentRoleKey === 'tenant_admin' && activeContext?.tenantId && tenantSchools.length > 0
      ? 'tenant'
      : assignedSchoolContexts.length > 1
        ? 'assigned'
        : null;

  const schoolSwitcherOptions = useMemo<AuthorizedContext[]>(() => {
    if (schoolSwitcherMode === 'platform') return scopedPlatformSchools;
    const q = schoolSearch.trim().toLowerCase();
    if (schoolSwitcherMode === 'tenant') {
      const filtered = q
        ? tenantSchools.filter(
            (s) => s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
          )
        : tenantSchools;
      return filtered.map((s) => ({
        key: `SCHOOL:${s.tenantId}:${s.id}`,
        scope: 'TENANT',
        tenantId: s.tenantId,
        tenantName: s.tenantName,
        schoolId: s.id,
        schoolName: s.name,
        schoolCode: s.code,
        operatingModel: s.operatingModel,
        campusId: null,
        campusName: null,
        campusCode: null,
        isDefaultCampus: false,
        roleKeys: ['tenant_admin'],
        permissions: activeContext?.permissions ?? [],
      }));
    }
    if (schoolSwitcherMode === 'assigned') {
      return q
        ? assignedSchoolContexts.filter(
            (s) =>
              (s.schoolName ?? '').toLowerCase().includes(q) ||
              (s.schoolCode ?? '').toLowerCase().includes(q) ||
              s.tenantName.toLowerCase().includes(q)
          )
        : assignedSchoolContexts;
    }
    return [];
  }, [
    schoolSwitcherMode,
    scopedPlatformSchools,
    tenantSchools,
    assignedSchoolContexts,
    schoolSearch,
    activeContext?.permissions,
  ]);

  const totalSchoolOptionCount =
    schoolSwitcherMode === 'platform'
      ? totalScopedSchoolCount
      : schoolSwitcherMode === 'tenant'
        ? tenantSchools.length
        : schoolSwitcherMode === 'assigned'
          ? assignedSchoolContexts.length
          : 0;

  const showSchoolSearch = Boolean(schoolSwitcherMode) && totalSchoolOptionCount >= 5;
  const allowAllSchoolsOption =
    schoolSwitcherMode === 'platform' || schoolSwitcherMode === 'tenant';

  const branchSwitcherMode: 'school' | 'assigned' | null =
    isSchoolWideRole && activeContext?.schoolId && schoolBranches.length > 1
      ? 'school'
      : assignedCampusContexts.length > 1
        ? 'assigned'
        : null;

  const branchSwitcherOptions = useMemo<AuthorizedContext[]>(() => {
    const q = branchSearch.trim().toLowerCase();
    if (branchSwitcherMode === 'school' && activeContext) {
      const filtered = q
        ? schoolBranches.filter(
            (b) => b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)
          )
        : schoolBranches;
      return filtered.map((b) => ({
        ...activeContext,
        key: `CAMPUS:${activeContext.tenantId}:${activeContext.schoolId}:${b.id}`,
        campusId: b.id,
        campusName: b.name,
        campusCode: b.code,
        isDefaultCampus: b.isDefault,
      }));
    }
    if (branchSwitcherMode === 'assigned') {
      return q
        ? assignedCampusContexts.filter(
            (c) =>
              (c.campusName ?? '').toLowerCase().includes(q) ||
              (c.campusCode ?? '').toLowerCase().includes(q) ||
              (c.schoolName ?? '').toLowerCase().includes(q)
          )
        : assignedCampusContexts;
    }
    return [];
  }, [branchSwitcherMode, activeContext, schoolBranches, assignedCampusContexts, branchSearch]);

  const allBranchesContext = useMemo<AuthorizedContext | null>(() => {
    if (branchSwitcherMode !== 'school' || !activeContext) return null;
    return {
      ...activeContext,
      key: `${activeContext.scope}:${activeContext.tenantId}:${activeContext.schoolId ?? ''}`,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
    };
  }, [branchSwitcherMode, activeContext]);

  const totalBranchOptionCount =
    branchSwitcherMode === 'school'
      ? schoolBranches.length
      : branchSwitcherMode === 'assigned'
        ? assignedCampusContexts.length
        : 0;

  const showBranchSearch = Boolean(branchSwitcherMode) && totalBranchOptionCount >= 5;

  const activeTenantContext = useMemo<AuthorizedContext | null>(() => {
    if (!activeContext?.tenantId) return null;
    if (!user?.isPlatformAdmin && currentRoleKey !== 'tenant_admin') return null;
    return {
      key: `TENANT:${activeContext.tenantId}`,
      scope: 'TENANT',
      tenantId: activeContext.tenantId,
      tenantName: activeContext.tenantName,
      schoolId: null,
      schoolName: null,
      schoolCode: null,
      operatingModel: null,
      campusId: null,
      campusName: null,
      campusCode: null,
      isDefaultCampus: false,
      roleKeys: user?.isPlatformAdmin ? ['platform_admin', 'tenant_admin'] : ['tenant_admin'],
      permissions: user?.isPlatformAdmin ? [] : activeContext.permissions,
    };
  }, [user?.isPlatformAdmin, currentRoleKey, activeContext?.tenantId, activeContext?.tenantName, activeContext?.permissions]);

  const handleSwitch = async (ctx: AuthorizedContext | null, nextRoleKey?: string) => {
    setContextMenuOpen(false);
    setSchoolMenuOpen(false);
    setBranchMenuOpen(false);
    setRoleMenuOpen(false);
    setContextSearch('');
    setSchoolSearch('');
    setBranchSearch('');
    try {
      if (ctx && nextRoleKey) {
        await switchRole(nextRoleKey, ctx);
        notify('success', `Switched to ${formatRoleLabel(nextRoleKey)} · ${formatContextLabel(ctx)}.`);
      } else {
        const clearingSchool =
          Boolean(ctx && !ctx.schoolId && ctx.scope === 'TENANT' && activeContext?.schoolId);
        const clearingBranch =
          Boolean(ctx && ctx.schoolId && !ctx.campusId && activeContext?.campusId);
        await switchContext(ctx);
        notify(
          'success',
          !ctx
            ? 'Switched to All Organizations (Platform view).'
            : clearingSchool
              ? `Switched to All Schools in ${ctx.tenantName}.`
              : clearingBranch
                ? `Switched to All Branches in ${ctx.schoolName ?? ctx.tenantName}.`
                : `Switched context to ${formatContextLabel(ctx)}.`
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch context.');
    }
  };

  const handleRoleSelect = async (entry: {
    roleKey: string;
    ctx: AuthorizedContext | null;
    isAssigned?: boolean;
  }) => {
    setRoleMenuOpen(false);
    setBranchMenuOpen(false);
    setSchoolMenuOpen(false);
    try {
      await switchRole(entry.roleKey, entry.ctx);
      notify(
        'success',
        entry.isAssigned === false
          ? `Switched to ${formatRoleLabel(entry.roleKey)} privileges.`
          : `Active role set to ${formatRoleLabel(entry.roleKey)}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch role.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', true);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => navigate('/app/dashboard')}
          className="focus-visible:outline-2 focus-visible:outline-[#228B22] rounded"
        >
          <BrandLogo size={28} />
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            path === item.path ||
            (item.path === '/app/organization' && path === '/app/organizations/new') ||
            (item.path === '/app/schools' &&
              (path.startsWith('/app/schools/') || path === '/app/tenancy')) ||
            (item.path === '/app/users' && path === '/app/memberships');
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                navigate(item.path);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                active
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#228B22] dark:text-[#4ade80]' : 'text-slate-400 dark:text-slate-500'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="px-2 mb-2.5">
          <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
            {user?.fullName ?? 'Account'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {user?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-10">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 sm:px-5 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline whitespace-nowrap">
                {breadcrumb ?? formatRoleBreadcrumb(activeContext, currentRoleKey)}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 min-w-0">
            <div ref={switchersRef} className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Organization Switcher (active Platform Admin role only) */}
              {Boolean(user?.isPlatformAdmin) && currentRoleKey === 'platform_admin' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setContextMenuOpen((v) => !v);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setRoleMenuOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={contextMenuOpen}
                  aria-label={user?.isPlatformAdmin ? 'Switch organization' : 'Switch workspace'}
                  className="h-9 max-w-[170px] sm:max-w-[190px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  {user?.isPlatformAdmin ? (
                    <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="hidden sm:inline truncate">
                    {user?.isPlatformAdmin
                      ? activeContext?.tenantName ?? 'All Organizations'
                      : activeContext
                        ? activeContext.schoolName ?? activeContext.tenantName
                        : 'No workspace'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {contextMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {user?.isPlatformAdmin ? 'Switch organization' : 'Switch workspace'}
                    </div>
                    {showContextSearch && (
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                        <div className="relative">
                          <Search
                            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={contextSearch}
                            onChange={(e) => setContextSearch(e.target.value)}
                            placeholder="Filter organizations..."
                            aria-label="Filter organizations"
                            className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                          />
                        </div>
                      </div>
                    )}
                    <div className="max-h-72 overflow-y-auto">
                      {user?.isPlatformAdmin ? (
                        <>
                          {!contextSearch.trim() && (
                            <button
                              type="button"
                              onClick={() => void handleSwitch(null)}
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                !activeContext
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Globe className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-xs font-medium truncate">All Organizations</p>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    Platform-wide view
                                  </p>
                                </div>
                              </div>
                              {!activeContext && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              )}
                            </button>
                          )}

                          {platformGroups.length === 0 ? (
                            <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                              {contextSearch.trim()
                                ? 'No matching organizations.'
                                : 'No organizations created yet.'}
                            </div>
                          ) : (
                            platformGroups.map(({ tenant, tenantCtx }) => {
                              const isTenantSelected = activeContext?.tenantId === tenant.id;
                              const totalSchools = platformSchoolCountByTenant.get(tenant.id) ?? 0;
                              return (
                                <button
                                  key={tenant.id}
                                  type="button"
                                  onClick={() => void handleSwitch(tenantCtx)}
                                  className={`w-full px-3 py-2.5 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                    isTenantSelected
                                      ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Landmark className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold truncate">{tenant.name}</p>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {totalSchools} {totalSchools === 1 ? 'school' : 'schools'}
                                      </p>
                                    </div>
                                  </div>
                                  {isTenantSelected && (
                                    <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          )}
                        </>
                      ) : (contexts.length === 0 && !activeContext) ? (
                        <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                          No authorized contexts yet.
                        </div>
                      ) : (
                        (contexts.length > 0 ? contexts : activeContext ? [activeContext] : []).map((ctx) => {
                          const isSelected = activeContext?.key === ctx.key;
                          return (
                            <button
                              key={ctx.key}
                              type="button"
                              onClick={() => void handleSwitch(ctx)}
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                                isSelected
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">
                                  {ctx.schoolName ?? ctx.tenantName}
                                  {ctx.campusName ? ` — ${ctx.campusName}` : ''}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {ctx.tenantName} · {ctx.scope}
                                </p>
                              </div>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div
                      className={`border-t border-slate-100 dark:border-slate-800 ${
                        !user?.isPlatformAdmin && (canViewSchools || canViewBranches)
                          ? 'grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-800'
                          : 'grid grid-cols-1'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setContextMenuOpen(false);
                          navigate('/app/organization');
                        }}
                        className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                      >
                        {user?.isPlatformAdmin ? 'Manage organizations' : 'Organizations'}
                      </button>
                      {!user?.isPlatformAdmin && (canViewSchools || canViewBranches) && (
                        <button
                          type="button"
                          onClick={() => {
                            setContextMenuOpen(false);
                            navigate(canViewSchools ? '/app/schools' : '/app/branches');
                          }}
                          className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                        >
                          {canViewSchools ? 'Schools' : 'Branches'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Schools Switcher (Platform Admin, Org Admin, or multi-school users) */}
              {schoolSwitcherMode && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSchoolMenuOpen((v) => !v);
                      setContextMenuOpen(false);
                      setBranchMenuOpen(false);
                      setRoleMenuOpen(false);
                      setProfileMenuOpen(false);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={schoolMenuOpen}
                    aria-label="Switch school"
                    className="h-9 max-w-[165px] sm:max-w-[185px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <GraduationCap className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="hidden sm:inline truncate">
                      {activeContext?.schoolName ?? 'All Schools'}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>

                  {schoolMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {activeContext?.tenantName && schoolSwitcherMode !== 'assigned'
                          ? `Schools in ${activeContext.tenantName}`
                          : schoolSwitcherMode === 'assigned'
                            ? 'Switch assigned school'
                            : 'Switch school (all organizations)'}
                      </div>
                      {showSchoolSearch && (
                        <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="relative">
                            <Search
                              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={schoolSearch}
                              onChange={(e) => setSchoolSearch(e.target.value)}
                              placeholder="Filter schools..."
                              aria-label="Filter schools"
                              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="max-h-72 overflow-y-auto">
                        {allowAllSchoolsOption && !schoolSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(activeTenantContext)}
                            className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                              !activeContext?.schoolId
                                ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <GraduationCap className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">All Schools</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {activeContext?.tenantName
                                    ? `Every school in ${activeContext.tenantName}`
                                    : 'Across all organizations'}
                                </p>
                              </div>
                            </div>
                            {!activeContext?.schoolId && (
                              <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                            )}
                          </button>
                        )}

                        {schoolSwitcherOptions.length === 0 ? (
                          <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                            {schoolSearch.trim()
                              ? 'No matching schools.'
                              : activeContext?.tenantName
                                ? 'No schools in this organization yet.'
                                : 'No schools created yet.'}
                          </div>
                        ) : (
                          schoolSwitcherOptions.map((sCtx) => {
                            const isSelected = activeContext?.schoolId === sCtx.schoolId;
                            return (
                              <button
                                key={sCtx.key}
                                type="button"
                                onClick={() => void handleSwitch(sCtx)}
                                className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                  isSelected
                                    ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">
                                      {sCtx.schoolName}
                                      {sCtx.schoolCode && (
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          {sCtx.schoolCode}
                                        </span>
                                      )}
                                    </p>
                                    {(schoolSwitcherMode === 'assigned' || !activeContext?.tenantId) && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {sCtx.tenantName}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                      {canViewSchools && (
                        <div className="border-t border-slate-100 dark:border-slate-800 grid grid-cols-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSchoolMenuOpen(false);
                              navigate('/app/schools');
                            }}
                            className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                          >
                            Manage schools
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Branches Switcher (School-wide roles on multi-branch schools, or multi-campus roles) */}
              {branchSwitcherMode && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setBranchMenuOpen((v) => !v);
                      setContextMenuOpen(false);
                      setSchoolMenuOpen(false);
                      setRoleMenuOpen(false);
                      setProfileMenuOpen(false);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={branchMenuOpen}
                    aria-label="Switch branch"
                    className="h-9 max-w-[165px] sm:max-w-[185px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  >
                    <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="hidden sm:inline truncate">
                      {activeContext?.campusName ?? 'All Branches'}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>

                  {branchMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-72 sm:w-80 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {branchSwitcherMode === 'school' && activeContext?.schoolName
                          ? `Branches in ${activeContext.schoolName}`
                          : 'Switch assigned branch'}
                      </div>
                      {showBranchSearch && (
                        <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="relative">
                            <Search
                              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                              aria-hidden="true"
                            />
                            <input
                              type="text"
                              value={branchSearch}
                              onChange={(e) => setBranchSearch(e.target.value)}
                              placeholder="Filter branches..."
                              aria-label="Filter branches"
                              className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
                            />
                          </div>
                        </div>
                      )}
                      <div className="max-h-72 overflow-y-auto">
                        {branchSwitcherMode === 'school' && allBranchesContext && !branchSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(allBranchesContext)}
                            className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                              !activeContext?.campusId
                                ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <GitBranch className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">All Branches</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  Every branch in {activeContext?.schoolName ?? 'this school'}
                                </p>
                              </div>
                            </div>
                            {!activeContext?.campusId && (
                              <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                            )}
                          </button>
                        )}

                        {branchSwitcherOptions.length === 0 ? (
                          <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                            No matching branches.
                          </div>
                        ) : (
                          branchSwitcherOptions.map((bCtx) => {
                            const isSelected = activeContext?.campusId === bCtx.campusId;
                            return (
                              <button
                                key={bCtx.key}
                                type="button"
                                onClick={() => void handleSwitch(bCtx)}
                                className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 ${
                                  isSelected
                                    ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">
                                      {bCtx.campusName}
                                      {bCtx.campusCode && (
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          {bCtx.campusCode}
                                        </span>
                                      )}
                                    </p>
                                    {branchSwitcherMode === 'assigned' && bCtx.schoolName && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        {bCtx.schoolName}
                                      </p>
                                    )}
                                    {branchSwitcherMode === 'school' && bCtx.isDefaultCampus && (
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        Main campus
                                      </p>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                      {canViewBranches && (
                        <div className="border-t border-slate-100 dark:border-slate-800 grid grid-cols-1">
                          <button
                            type="button"
                            onClick={() => {
                              setBranchMenuOpen(false);
                              navigate('/app/branches');
                            }}
                            className="px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 text-center"
                          >
                            Manage branches
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Role Switcher (Platform Admin only; other roles see a static badge) */}
              <div className="relative">
                {isPlatformAdminAccount ? (
                <button
                  type="button"
                  onClick={() => {
                    setRoleMenuOpen((v) => !v);
                    setContextMenuOpen(false);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={roleMenuOpen}
                  aria-label="Switch role"
                  className="h-9 max-w-[150px] sm:max-w-[170px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <Shield className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  <span className="hidden sm:inline truncate">{currentRoleLabel}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
                ) : (
                <div
                  aria-label={`Current role: ${currentRoleLabel}`}
                  className="h-9 max-w-[170px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <Shield className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  <span className="hidden sm:inline truncate">{currentRoleLabel}</span>
                </div>
                )}

                {isPlatformAdminAccount && roleMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-64 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="max-h-80 overflow-y-auto">
                      {assignedRoleOptions.length > 0 && (
                        <>
                          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Assigned roles
                          </div>
                          {assignedRoleOptions.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() =>
                                void handleRoleSelect({
                                  roleKey: entry.roleKey,
                                  ctx: entry.ctx,
                                  isAssigned: true,
                                })
                              }
                              className={`w-full px-3 py-2.5 text-left transition-colors border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                                entry.isActive
                                  ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">{entry.label}</p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                  {entry.subtitle}
                                </p>
                              </div>
                              {entry.isActive && (
                                <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                              )}
                            </button>
                          ))}
                        </>
                      )}

                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        All roles
                      </div>
                      {allRoleOptions.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() =>
                            void handleRoleSelect({
                              roleKey: entry.roleKey,
                              ctx: entry.ctx,
                              isAssigned: entry.isAssigned,
                            })
                          }
                          className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 ${
                            entry.isActive
                              ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium truncate">{entry.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {entry.subtitle}
                            </p>
                          </div>
                          {entry.isActive && (
                            <Check className="w-3.5 h-3.5 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              {/* Profile Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((v) => !v);
                    setContextMenuOpen(false);
                    setSchoolMenuOpen(false);
                    setBranchMenuOpen(false);
                    setRoleMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label="Open profile menu"
                  className="h-9 px-2 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <UserAvatar
                    avatarUrl={user?.avatarUrl}
                    fullName={user?.fullName}
                    email={user?.email}
                    sizeClass="w-6 h-6"
                    textClass="text-[11px]"
                    roundedClass="rounded-md"
                  />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {user?.fullName?.split(/\s+/)[0] ?? 'Profile'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {profileMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-1.5 w-60 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden"
                  >
                    <div className="px-3.5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                      <UserAvatar
                        avatarUrl={user?.avatarUrl}
                        fullName={user?.fullName}
                        email={user?.email}
                        sizeClass="w-9 h-9"
                        textClass="text-xs"
                        roundedClass="rounded-full"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {user?.fullName ?? 'Account'}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {user?.email}
                        </p>
                        <p className="text-[11px] text-[#1B6E1B] dark:text-[#4ade80] font-medium mt-0.5">
                          {currentRoleLabel}
                        </p>
                      </div>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          navigate('/app/account');
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
                      >
                        <UserCircle2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>Profile &amp; account</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void handleLogout();
                        }}
                        className="w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2 transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full px-4 sm:px-5 lg:px-6 py-6 sm:py-8">
          {actions && (
            <div className="mb-5 flex flex-wrap items-center justify-end gap-2">
              {actions}
            </div>
          )}
          {children}
        </main>

        <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50">
          <div className="w-full px-4 sm:px-5 lg:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <p className="whitespace-nowrap">
              &copy; {new Date().getFullYear()} Darasa360
              <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
              School Management Platform
            </p>
            <nav className="flex flex-wrap items-center justify-center gap-5" aria-label="Footer navigation">
              {(canViewSchools || canViewBranches) && (
                <button
                  type="button"
                  onClick={() => navigate(canViewSchools ? '/app/schools' : '/app/branches')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  {canViewSchools ? 'Schools' : 'Branches'}
                </button>
              )}
              {user?.isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('/app/api-docs')}
                  className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  API Docs
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/app/account')}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Account
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                {theme === 'dark' ? 'Light theme' : 'Dark theme'}
              </button>
            </nav>
          </div>
        </footer>
      </div>
    </div>
  );
}
