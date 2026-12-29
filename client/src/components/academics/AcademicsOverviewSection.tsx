import React from 'react';
import {
  ArrowRight,
  BookMarked,
  Calendar,
  CalendarRange,
  GraduationCap,
  Layers,
  ListOrdered,
  Split,
  UserPlus,
} from 'lucide-react';
import { useRouter } from '../../lib/router.tsx';
import type { AcademicsWorkspaceData } from './academicsShared.tsx';

export function AcademicsOverviewSection({ data }: { data: AcademicsWorkspaceData }) {
  const { navigate } = useRouter();
  const {
    overview,
    campuses,
    currentYear,
    currentTerm,
    enabledCurricula,
    cbeSubjectsCount,
    igcseSubjectsCount,
    cbeGradesCount,
    igcseGradesCount,
    activeEnrollmentsCount,
    isStandalone,
  } = data;

  const uniqueStreamsCount = React.useMemo(() => {
    const names = new Set<string>();
    for (const cls of overview.classes) {
      const normalized = cls.streamName?.trim().toLowerCase();
      if (normalized) names.add(normalized);
    }
    return names.size;
  }, [overview.classes]);

  const assignedToStreamCount = React.useMemo(
    () => overview.classes.filter((c) => Boolean(c.streamName?.trim())).length,
    [overview.classes]
  );

  const modules = [
    {
      key: 'years',
      title: 'Academic Years',
      path: '/app/academics/years',
      icon: Calendar,
      metric: `${overview.academicYears.length}`,
      metricLabel: `year${overview.academicYears.length === 1 ? '' : 's'}`,
      status: currentYear
        ? `${currentYear.code} · ${currentYear.name}`
        : 'No academic year set',
      description:
        'Create annual academic calendars, assign unique year codes, and set the active year.',
    },
    {
      key: 'terms',
      title: 'Terms',
      path: '/app/academics/terms',
      icon: CalendarRange,
      metric: `${overview.terms.length}`,
      metricLabel: `term${overview.terms.length === 1 ? '' : 's'}`,
      status: currentTerm
        ? `${currentTerm.code} · ${currentTerm.name} active`
        : 'No active term set',
      description:
        'Schedule terms by academic year with term codes, activate the current term, and lock closed terms.',
    },
    {
      key: 'curricula',
      title: 'Curricula',
      path: '/app/academics/curricula',
      icon: Layers,
      metric: `${enabledCurricula.length}`,
      metricLabel: 'enabled track' + (enabledCurricula.length === 1 ? '' : 's'),
      status:
        enabledCurricula.length > 0 ? enabledCurricula.join(' · ') : 'No curricula enabled yet',
      description: isStandalone
        ? 'Enable or disable Kenyan CBE and Cambridge IGCSE tracks offered by your school.'
        : `Manage CBE and IGCSE availability across ${campuses.length} active campus${campuses.length === 1 ? '' : 'es'}.`,
    },
    {
      key: 'grades',
      title: 'Grade Levels',
      path: '/app/academics/grades',
      icon: ListOrdered,
      metric: `${overview.gradeLevels.length}`,
      metricLabel: `grade${overview.gradeLevels.length === 1 ? '' : 's'}`,
      status:
        overview.gradeLevels.length > 0
          ? `${cbeGradesCount} CBE · ${igcseGradesCount} IGCSE`
          : 'No grade levels yet',
      description:
        'Configure grade levels, short codes, curriculum tracks, and learner progression order.',
    },
    {
      key: 'classes',
      title: 'Classes',
      path: '/app/academics/classes',
      icon: GraduationCap,
      metric: `${overview.classes.length}`,
      metricLabel: `class${overview.classes.length === 1 ? '' : 'es'}`,
      status:
        overview.classes.length > 0
          ? `${overview.classes.reduce((sum, c) => sum + (c.studentCount ?? 0), 0)} learners seated`
          : 'No classes configured yet',
      description:
        'Manage class records, room capacities, and campus-scoped rosters linked to grade levels.',
    },
    {
      key: 'streams',
      title: 'Streams',
      path: '/app/academics/streams',
      icon: Split,
      metric: `${uniqueStreamsCount}`,
      metricLabel: `stream${uniqueStreamsCount === 1 ? '' : 's'}`,
      status:
        uniqueStreamsCount > 0
          ? `${assignedToStreamCount} of ${overview.classes.length} classes assigned`
          : 'No streams defined yet',
      description:
        'Organize stream cohorts, rename streams in bulk, and assign streams across grades and campuses.',
    },
    {
      key: 'subjects',
      title: 'Subjects',
      path: '/app/academics/subjects',
      icon: BookMarked,
      metric: `${overview.subjects.length}`,
      metricLabel: 'configured subject' + (overview.subjects.length === 1 ? '' : 's'),
      status:
        overview.subjects.length > 0
          ? `${cbeSubjectsCount} CBE · ${igcseSubjectsCount} IGCSE`
          : 'No subjects configured yet',
      description:
        'Maintain Kenyan CBE learning areas and Cambridge IGCSE syllabus codes side by side.',
    },
    {
      key: 'enrollments',
      title: 'Enrollments',
      path: '/app/academics/enrollments',
      icon: UserPlus,
      metric: `${overview.enrollments.length}`,
      metricLabel: 'placement record' + (overview.enrollments.length === 1 ? '' : 's'),
      status:
        overview.enrollments.length > 0
          ? `${activeEnrollmentsCount} currently enrolled`
          : 'No student placements yet',
      description:
        'Place learners into classes by academic year and record promotions, transfers, or graduations.',
    },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Academic Modules
        </h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Open any module below or jump directly from the Academics menu in the sidebar.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {modules.map((mod) => {
          const Icon = mod.icon;
          return (
            <button
              key={mod.key}
              type="button"
              onClick={() => navigate(mod.path)}
              className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#228B22]/50 dark:hover:border-[#4ade80]/40 p-5 flex flex-col justify-between transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="w-9 h-9 rounded-lg bg-[#228B22]/10 dark:bg-[#228B22]/20 text-[#1B6E1B] dark:text-[#4ade80] inline-flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="text-right">
                    <p className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100 leading-none">
                      {mod.metric}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {mod.metricLabel}
                    </p>
                  </div>
                </div>

                <h3 className="mt-4 font-display text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#1B6E1B] dark:group-hover:text-[#4ade80] transition-colors">
                  {mod.title}
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {mod.description}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  {mod.status}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] shrink-0">
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
