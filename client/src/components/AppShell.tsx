import React, { useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  ChevronDown,
  FileCode2,
  GraduationCap,
  KeyRound,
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
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { useToast } from './ToastProvider.tsx';
import type { AuthorizedContext } from '../../../shared/types.ts';

interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview', path: '/app/dashboard', icon: LayoutDashboard },
  { label: 'Academics', path: '/app/academics', icon: BookOpen, permission: 'academic.read' },
  { label: 'Students', path: '/app/students', icon: GraduationCap, permission: 'student.read' },
  { label: 'Staff', path: '/app/staff', icon: Briefcase, permission: 'staff.read' },
  { label: 'Schools', path: '/app/schools', icon: Building2 },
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
  const { user, activeContext, contexts, switchContext, logout, theme, toggleTheme, hasPermission } =
    useAuth();
  const { path, navigate } = useRouter();
  const { notify } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!item.permission) return true;
    // Always keep Audit Logs accessible for clarity if user has no tenant yet,
    // or strictly gate when inside an active context.
    if (!activeContext) return true;
    return hasPermission(item.permission);
  });

  const handleSwitch = async (ctx: AuthorizedContext) => {
    setSwitcherOpen(false);
    try {
      await switchContext(ctx);
      notify('success', `Switched context to ${formatContextLabel(ctx)}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch context.');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', true);
  };

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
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

      {/* Prominent Context Switcher */}
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-slate-800 relative">
        <p className="px-1.5 mb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          Active Context
        </p>
        <button
          type="button"
          onClick={() => setSwitcherOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {activeContext ? activeContext.schoolName ?? activeContext.tenantName : 'No workspace'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {activeContext
                ? `${activeContext.scope} · ${activeContext.roleKeys[0] ?? 'member'}`
                : 'Create or join a tenant'}
            </p>
          </div>
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        {switcherOpen && (
          <div className="absolute left-3.5 right-3.5 top-full mt-1 z-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-64 overflow-y-auto">
            {contexts.length === 0 ? (
              <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
                No authorized contexts yet.
              </div>
            ) : (
              contexts.map((ctx) => {
                const isSelected = activeContext?.key === ctx.key;
                return (
                  <button
                    key={ctx.key}
                    type="button"
                    onClick={() => handleSwitch(ctx)}
                    className={`w-full px-3 py-2 text-left transition-colors border-b last:border-b-0 border-slate-100 dark:border-slate-800 ${
                      isSelected
                        ? 'bg-[#228B22]/8 text-slate-900 dark:text-slate-100'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <p className="text-xs font-medium truncate">
                      {ctx.schoolName ?? ctx.tenantName}
                      {ctx.campusName ? ` — ${ctx.campusName}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {ctx.tenantName} · {ctx.scope} · {ctx.roleKeys.join(', ')}
                    </p>
                  </button>
                );
              })
            )}
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen(false);
                navigate('/app/schools');
              }}
              className="w-full px-3 py-2 text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:bg-slate-50 dark:hover:bg-slate-800 border-t border-slate-200 dark:border-slate-800 text-left"
            >
              Manage schools
            </button>
          </div>
        )}
      </div>

      <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto" aria-label="Primary navigation">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active =
            path === item.path ||
            (item.path === '/app/schools' &&
              (path.startsWith('/app/schools/') || path === '/app/organizations/new'));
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
        <header className="h-16 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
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
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>

        <footer className="mt-auto border-t border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <p className="whitespace-nowrap">
              &copy; {new Date().getFullYear()} Darasa360
              <span aria-hidden="true" className="mx-2 text-slate-300 dark:text-slate-700">·</span>
              School Management Platform
            </p>
            <nav className="flex flex-wrap items-center justify-center gap-5" aria-label="Footer navigation">
              <button
                type="button"
                onClick={() => navigate('/app/schools')}
                className="hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Schools
              </button>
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
