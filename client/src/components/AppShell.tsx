import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  FileCode2,
  GitBranch,
  GraduationCap,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Shield,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { getSchoolsBranchAccess, useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from './BrandLogo.tsx';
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
  { label: 'Organization', path: '/app/organization', icon: Landmark },
  { label: 'Schools', path: '/app/schools', icon: Building2 },
  { label: 'Branches', path: '/app/branches', icon: GitBranch },
  { label: 'Users', path: '/app/users', icon: UserCircle2, platformAdminOnly: true },
  { label: 'Memberships', path: '/app/memberships', icon: Users },
  { label: 'Roles', path: '/app/roles', icon: Shield },
  { label: 'Permissions', path: '/app/permissions', icon: KeyRound },
  { label: 'Audit Logs', path: '/app/audit', icon: ScrollText, permission: 'audit.read' },
  { label: 'Isolation Tests', path: '/app/isolation', icon: ShieldCheck },
  { label: 'API Docs', path: '/app/api-docs', icon: FileCode2 },
  { label: 'Account', path: '/app/account', icon: UserCircle2 },
];

export function formatContextLabel(ctx: AuthorizedContext | null): string {
  if (!ctx) return 'No context selected';
  if (ctx.scope === 'TENANT') return ctx.tenantName;
  if (ctx.scope === 'SCHOOL') return `${ctx.schoolName ?? ctx.tenantName} · All Campuses`;
  return `${ctx.schoolName ?? ctx.tenantName} · ${ctx.campusName ?? 'Campus'}`;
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
  const [roleMenuOpen, setRoleMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const switchersRef = useRef<HTMLDivElement | null>(null);

  const profileInitials = useMemo(() => {
    const raw = (user?.fullName || user?.email || 'U').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase();
  }, [user?.fullName, user?.email]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (switchersRef.current && !switchersRef.current.contains(e.target as Node)) {
        setContextMenuOpen(false);
        setRoleMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenuOpen(false);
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

  useEffect(() => {
    if (!user?.isPlatformAdmin) {
      setPlatformTenants([]);
      return;
    }
    let cancelled = false;
    apiFetch<{ tenants: Array<{ id: string; name: string; slug: string }> }>('/platform/tenants')
      .then((res) => {
        if (!cancelled && Array.isArray(res.tenants)) {
          setPlatformTenants(res.tenants);
        }
      })
      .catch(() => {
        // ignore if unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [user?.isPlatformAdmin, activeContext?.tenantId]);

  useEffect(() => {
    if (!user) return;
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
  }, [user, activeContext?.tenantId]);

  const currentRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? (user?.isPlatformAdmin ? 'platform_admin' : null);

  const assignedRoleOptions = useMemo(() => {
    const entries: Array<{
      id: string;
      roleKey: string;
      label: string;
      subtitle: string;
      ctx: AuthorizedContext | null;
      isActive: boolean;
    }> = [];

    if (user?.isPlatformAdmin) {
      entries.push({
        id: 'assigned:platform_admin',
        roleKey: 'platform_admin',
        label: 'Platform Admin',
        subtitle: 'Platform scope',
        ctx: null,
        isActive: currentRoleKey === 'platform_admin',
      });
    }

    for (const ctx of contexts) {
      const roles = ctx.roleKeys.length > 0 ? ctx.roleKeys : ['member'];
      for (const roleKey of roles) {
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
  }, [contexts, activeContext, currentRoleKey, user?.isPlatformAdmin]);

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
      const matchingCtx = isPlatform
        ? null
        : contexts.find((c) => c.roleKeys.includes(roleKey)) ?? null;
      const isAssigned = isPlatform ? Boolean(user?.isPlatformAdmin) : Boolean(matchingCtx);
      const isActive = isPlatform
        ? currentRoleKey === 'platform_admin'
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
  }, [availableRoles, contexts, activeContext, currentRoleKey, user?.isPlatformAdmin]);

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
    // Always keep Audit Logs accessible for clarity if user has no tenant yet,
    // or strictly gate when inside an active context.
    if (!activeContext) return true;
    return hasPermission(item.permission);
  });

  const switcherContexts = useMemo<AuthorizedContext[]>(() => {
    if (!user?.isPlatformAdmin || platformTenants.length === 0) return contexts;
    const seenTenants = new Set(contexts.map((c) => c.tenantId));
    const extras: AuthorizedContext[] = platformTenants
      .filter((t) => !seenTenants.has(t.id))
      .map((t) => ({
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
        roleKeys: ['platform_admin'],
        permissions: [],
      }));
    return [...contexts, ...extras];
  }, [user?.isPlatformAdmin, platformTenants, contexts]);

  const handleSwitch = async (ctx: AuthorizedContext, nextRoleKey?: string) => {
    setContextMenuOpen(false);
    setRoleMenuOpen(false);
    try {
      if (nextRoleKey) {
        await switchRole(nextRoleKey, ctx);
        notify('success', `Switched to ${formatRoleLabel(nextRoleKey)} · ${formatContextLabel(ctx)}.`);
      } else {
        await switchContext(ctx);
        notify('success', `Switched context to ${formatContextLabel(ctx)}.`);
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
              (path.startsWith('/app/schools/') || path === '/app/tenancy'));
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
                {breadcrumb ?? (activeContext ? activeContext.tenantName : 'Darasa360')}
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
              {/* Context Switcher */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setContextMenuOpen((v) => !v);
                    setRoleMenuOpen(false);
                    setProfileMenuOpen(false);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={contextMenuOpen}
                  aria-label="Switch workspace"
                  className="h-9 max-w-[180px] sm:max-w-[200px] px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="hidden sm:inline truncate">
                    {activeContext
                      ? activeContext.schoolName ?? activeContext.tenantName
                      : 'No workspace'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {contextMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Switch workspace
                    </div>
                    <div className="max-h-64 overflow-y-auto">
                      {switcherContexts.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                          No authorized contexts yet.
                        </div>
                      ) : (
                        switcherContexts.map((ctx) => {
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
                        canViewSchools || canViewBranches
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
                        Organizations
                      </button>
                      {(canViewSchools || canViewBranches) && (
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

              {/* Role Switcher */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setRoleMenuOpen((v) => !v);
                    setContextMenuOpen(false);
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

                {roleMenuOpen && (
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
                    setRoleMenuOpen(false);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={profileMenuOpen}
                  aria-label="Open profile menu"
                  className="h-9 px-2 inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  <span className="w-6 h-6 rounded-md bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80] font-display text-[11px] font-semibold inline-flex items-center justify-center shrink-0">
                    {profileInitials}
                  </span>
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
                    <div className="px-3.5 py-3 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {user?.fullName ?? 'Account'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {user?.email}
                      </p>
                      <p className="text-[11px] text-[#1B6E1B] dark:text-[#4ade80] font-medium mt-1">
                        {currentRoleLabel}
                      </p>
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
              <button
                type="button"
                onClick={() => navigate('/app/api-docs')}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                API Docs
              </button>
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
