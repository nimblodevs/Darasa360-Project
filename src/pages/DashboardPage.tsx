import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  Circle,
  GraduationCap,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

export function DashboardPage() {
  const { user, activeContext, serverContext, contexts, refreshContexts } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();
  const [seeding, setSeeding] = useState(false);
  const [setupState, setSetupState] = useState<{
    hasAcademics: boolean;
    hasStudents: boolean;
    hasStaff: boolean;
  }>({ hasAcademics: false, hasStudents: false, hasStaff: false });

  useEffect(() => {
    let cancelled = false;
    async function checkSetup() {
      const schoolId = activeContext?.schoolId;
      if (!schoolId) {
        setSetupState({ hasAcademics: false, hasStudents: false, hasStaff: false });
        return;
      }
      try {
        const [acad, stu, stf] = await Promise.all([
          apiFetch<{ academicYears: unknown[]; classes: unknown[] }>(`/schools/${schoolId}/academics`).catch(() => null),
          apiFetch<{ total: number }>(`/schools/${schoolId}/students?limit=1`).catch(() => null),
          apiFetch<{ staff: unknown[] }>(`/schools/${schoolId}/staff`).catch(() => null),
        ]);
        if (cancelled) return;
        setSetupState({
          hasAcademics: Boolean(acad && (acad.academicYears.length > 0 || acad.classes.length > 0)),
          hasStudents: Boolean(stu && stu.total > 0),
          hasStaff: Boolean(stf && stf.staff.length > 0),
        });
      } catch {
        // Keep defaults quietly
      }
    }
    checkSetup();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.schoolId]);

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await apiFetch('/onboarding/seed-sample', { method: 'POST' });
      await refreshContexts();
      notify('success', 'Sample Kenyan schools group created (1 standalone, 1 multi-campus with 3 campuses).');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create sample workspace.');
    } finally {
      setSeeding(false);
    }
  };

  const permissions = serverContext?.permissions ?? activeContext?.permissions ?? [];

  const checklistSteps = [
    {
      label: 'Organization & tenant',
      detail: 'Global identity linked to a school group or standalone institution.',
      done: Boolean(activeContext?.tenantId),
      path: '/app/schools',
    },
    {
      label: 'Active school & campuses',
      detail: 'Configure standalone or multi-campus branch structure.',
      done: Boolean(activeContext?.schoolId),
      path: '/app/schools',
    },
    {
      label: 'Curricula & academic year',
      detail: 'Enable CBE and/or IGCSE, active year, terms, grades, and subjects.',
      done: setupState.hasAcademics,
      path: '/app/academics',
    },
    {
      label: 'Students & staff directory',
      detail: 'Enroll learners, add teachers, and assign classes.',
      done: setupState.hasStudents && setupState.hasStaff,
      path: setupState.hasStudents ? '/app/staff' : '/app/students',
    },
  ];
  const nextStepIdx = checklistSteps.findIndex((s) => !s.done);
  const completedSteps = checklistSteps.filter((s) => s.done).length;

  return (
    <AppShell
      title="Overview"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/isolation')}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors whitespace-nowrap shrink-0"
        >
          Run Isolation Tests
        </button>
      }
    >
      {/* Welcome / Active Context Hero */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6 sm:p-8">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Welcome back, {user?.fullName}
        </p>
        <h2 className="mt-1.5 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
          {activeContext
            ? `${activeContext.schoolName ?? activeContext.tenantName}${activeContext.campusName ? ` — ${activeContext.campusName}` : ''}`
            : 'Set up your first organization'}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          {activeContext
            ? `Operating within ${activeContext.tenantName} at ${activeContext.scope} scope. Every API request is evaluated against your active context, composite hierarchy constraints, and row-level isolation policies.`
            : 'Your global Darasa360 identity is active. Create an organization and school in Schools, or generate a sample Kenyan multi-tenant school group to explore standalone and multi-campus workflows.'}
        </p>

        {!activeContext && (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSeedSample}
              disabled={seeding}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {seeding ? 'Creating sample schools…' : 'Create sample school group'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/app/organizations/new')}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Create organization manually
            </button>
          </div>
        )}
      </div>

      {/* Concise Metric Row */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Authorized Contexts</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {contexts.length}
          </p>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Scope</p>
          <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            {activeContext?.scope ?? 'None'}
          </p>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Effective Permissions</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {permissions.length}
          </p>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Operating Model</p>
          <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            {activeContext?.operatingModel === 'MULTI_CAMPUS'
              ? 'Multi-Campus'
              : activeContext?.operatingModel === 'STANDALONE'
              ? 'Standalone'
              : 'Tenant'}
          </p>
        </div>
      </div>

      {/* Guided Setup Checklist */}
      <section className="mt-6 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Guided Setup Checklist
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Complete these core steps to prepare your school for dual-curriculum operations.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {completedSteps} / {checklistSteps.length} complete
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {checklistSteps.map((step, idx) => {
            const isNext = idx === nextStepIdx;
            return (
              <button
                key={step.label}
                type="button"
                onClick={() => navigate(step.path)}
                className={`text-left rounded-lg border p-3.5 transition-colors ${
                  step.done
                    ? 'border-[#228B22]/30 bg-[#228B22]/4 hover:bg-[#228B22]/8'
                    : isNext
                    ? 'border-[#FF6347]/45 bg-[#FF6347]/4 hover:bg-[#FF6347]/8'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  ) : (
                    <Circle
                      className={`w-4 h-4 shrink-0 ${
                        isNext ? 'text-[#FF6347] dark:text-[#FF8A75]' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                  )}
                  <span
                    className={`text-[11px] font-medium ${
                      step.done
                        ? 'text-[#228B22] dark:text-[#4ade80]'
                        : isNext
                        ? 'text-[#FF6347] dark:text-[#FF8A75]'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {step.done ? 'Done' : isNext ? 'Next step' : `Step ${idx + 1}`}
                  </span>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">{step.label}</p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{step.detail}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Workspace Links */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          {
            title: 'Academics & Curricula',
            description: 'Configure CBE and IGCSE tracks side by side, manage academic years, locked terms, classes, and subjects.',
            path: '/app/academics',
            icon: BookOpen,
            accent: 'text-[#FF6347] dark:text-[#FF8A75]',
          },
          {
            title: 'Student Information',
            description: 'Enroll students, manage profiles and enrollment statuses, link guardians, and preserve full audit history.',
            path: '/app/students',
            icon: GraduationCap,
            accent: 'text-[#228B22] dark:text-[#4ade80]',
          },
          {
            title: 'Staff & Assignments',
            description: 'Maintain campus-scoped staff directories and assign class or subject teachers per academic year.',
            path: '/app/staff',
            icon: Briefcase,
            accent: 'text-[#228B22] dark:text-[#4ade80]',
          },
          {
            title: 'Schools & Operating Models',
            description: 'Create organizations, standalone schools, and multi-campus branches with automatic default campus creation.',
            path: '/app/schools',
            icon: Building2,
            accent: 'text-[#228B22] dark:text-[#4ade80]',
          },
          {
            title: 'Roles & Permissions',
            description: 'Assign roles to members, create custom roles, and toggle fine-grained permissions per role.',
            path: '/app/roles',
            icon: Shield,
            accent: 'text-[#228B22] dark:text-[#4ade80]',
          },
          {
            title: 'Isolation Verification Suite',
            description: 'Execute live negative tests verifying cross-tenant denial, composite FKs, RLS policies, and module boundaries.',
            path: '/app/isolation',
            icon: ShieldCheck,
            accent: 'text-[#FF6347] dark:text-[#FF8A75]',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.path}
              type="button"
              onClick={() => navigate(card.path)}
              className="group text-left border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="flex items-start justify-between gap-4">
                <Icon className={`w-5 h-5 shrink-0 ${card.accent}`} />
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <h3 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {card.title}
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {card.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Effective Permissions List */}
      {permissions.length > 0 && (
        <section className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Effective Permissions in Active Context
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {permissions.length} granted
            </span>
          </div>
          <p className="mt-2 font-mono text-xs text-slate-600 dark:text-slate-400 leading-7">
            {permissions.join('  ·  ')}
          </p>
        </section>
      )}
    </AppShell>
  );
}
