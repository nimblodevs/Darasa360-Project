import React from 'react';
import {
  BookOpen,
  Calendar,
  GraduationCap,
  Layers,
  RefreshCw,
  Users,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { AcademicClassesSection } from '../components/academics/AcademicClassesSection.tsx';
import { AcademicCurriculaSection } from '../components/academics/AcademicCurriculaSection.tsx';
import { AcademicEnrollmentsSection } from '../components/academics/AcademicEnrollmentsSection.tsx';
import { AcademicGradesSection } from '../components/academics/AcademicGradesSection.tsx';
import { AcademicStreamsSection } from '../components/academics/AcademicStreamsSection.tsx';
import { AcademicSubjectsSection } from '../components/academics/AcademicSubjectsSection.tsx';
import { AcademicTermsSection } from '../components/academics/AcademicTermsSection.tsx';
import { AcademicYearsSection } from '../components/academics/AcademicYearsSection.tsx';
import { AcademicsOverviewSection } from '../components/academics/AcademicsOverviewSection.tsx';
import {
  ACADEMICS_PAGE_META,
  useAcademicsData,
  type AcademicsSection,
} from '../components/academics/academicsShared.tsx';

export function AcademicsPage({ section = 'overview' }: { section?: AcademicsSection }) {
  const data = useAcademicsData();
  const meta = ACADEMICS_PAGE_META[section];

  const {
    schools,
    selectedSchoolId,
    setSelectedSchoolId,
    selectedSchool,
    campuses,
    overview,
    loading,
    isInitialLoading,
    seeding,
    canManage,
    handleSeedSample,
    currentYear,
    currentTerm,
    enabledCurricula,
    cbeSubjectsCount,
    igcseSubjectsCount,
    activeEnrollmentsCount,
    isEmpty,
  } = data;

  const uniqueStreamsCount = React.useMemo(() => {
    const names = new Set<string>();
    for (const cls of overview.classes) {
      const normalized = cls.streamName?.trim().toLowerCase();
      if (normalized) names.add(normalized);
    }
    return names.size;
  }, [overview.classes]);

  const schoolInitials = (selectedSchool?.name ?? 'AC')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <AppShell
      title={meta.title}
      breadcrumb={
        section !== 'overview'
          ? selectedSchool
            ? `Academics · ${selectedSchool.name}`
            : 'Academics'
          : undefined
      }
    >
      {!selectedSchool ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-10 text-center">
          <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No school selected
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Create an organization and school first in Schools to configure academic years, terms, and curricula.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Scoped School Header Banner & Embedded KPI Strip (only on overview) */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-white/95 dark:bg-slate-900 ring-1 ring-white/25 flex items-center justify-center shrink-0 overflow-hidden">
                  {selectedSchool.logoUrl ? (
                    <img
                      src={selectedSchool.logoUrl}
                      alt={`${selectedSchool.name} logo`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-sm font-bold text-[#1B6E1B] dark:text-[#4ade80]">
                      {schoolInitials}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white truncate">
                    {selectedSchool.name}
                  </h2>
                  <p className="mt-0.5 text-xs text-emerald-100/90 truncate">
                    {selectedSchool.code ? `${selectedSchool.code} · ` : ''}
                    {selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'}
                    {` · ${meta.subtitle}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {schools.length > 1 && (
                  <select
                    aria-label="Select school"
                    value={selectedSchoolId}
                    onChange={(e) => setSelectedSchoolId(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-white/25 bg-white/15 hover:bg-white/20 text-xs font-medium text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/40"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id} className="text-slate-900 bg-white">
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {canManage && selectedSchoolId && (section === 'overview' || isEmpty) && (
                  <button
                    type="button"
                    onClick={handleSeedSample}
                    disabled={seeding}
                    className="h-9 px-3.5 text-xs font-semibold rounded-lg bg-white text-[#1B6E1B] hover:bg-emerald-50 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                    <span>{seeding ? 'Loading…' : 'Load sample CBE & IGCSE'}</span>
                  </button>
                )}
              </div>
            </div>

            {section === 'overview' && (
              <InfoCardStrip
                embedded
                loading={isInitialLoading}
                items={[
                  {
                    label: 'Current year',
                    value: currentYear?.name ?? 'Not set',
                    valueVariant: 'text',
                    icon: Calendar,
                    hint: currentTerm ? `Active: ${currentTerm.name}` : 'No active term',
                  },
                  {
                    label: 'Curricula',
                    value:
                      enabledCurricula.length === 0 ? 'None' : enabledCurricula.join(' · '),
                    valueVariant: 'text',
                    tone: enabledCurricula.length > 0 ? 'positive' : 'default',
                    icon: Layers,
                    hint: `${overview.gradeLevels.length} grade level${overview.gradeLevels.length === 1 ? '' : 's'}`,
                  },
                  {
                    label: 'Classes',
                    value: overview.classes.length,
                    icon: GraduationCap,
                    hint: `${uniqueStreamsCount} stream${uniqueStreamsCount === 1 ? '' : 's'} · ${campuses.length} campus${campuses.length === 1 ? '' : 'es'}`,
                  },
                  {
                    label: 'Subjects',
                    value: overview.subjects.length,
                    icon: BookOpen,
                    hint:
                      overview.subjects.length > 0
                        ? `${cbeSubjectsCount} CBE · ${igcseSubjectsCount} IGCSE`
                        : 'None configured',
                  },
                  {
                    label: 'Enrollments',
                    value: overview.enrollments.length,
                    icon: Users,
                    hint:
                      overview.enrollments.length > 0
                        ? `${activeEnrollmentsCount} enrolled`
                        : 'No placements yet',
                  },
                ]}
              />
            )}
          </section>

          {/* Empty state initializer banner */}
          {isEmpty && !loading && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Initialize your dual-curriculum academic structure
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Seed Kenyan CBE and Cambridge IGCSE grades, streams, subjects, and the 2026 3-term calendar in one step, or add each item manually.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={handleSeedSample}
                  disabled={seeding}
                  className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors shrink-0 whitespace-nowrap"
                >
                  {seeding ? 'Loading…' : 'Load sample CBE & IGCSE setup'}
                </button>
              )}
            </div>
          )}

          {section === 'overview' && <AcademicsOverviewSection data={data} />}
          {section === 'years' && <AcademicYearsSection data={data} />}
          {section === 'terms' && <AcademicTermsSection data={data} />}
          {section === 'curricula' && <AcademicCurriculaSection data={data} />}
          {section === 'grades' && <AcademicGradesSection data={data} />}
          {section === 'classes' && <AcademicClassesSection data={data} />}
          {section === 'streams' && <AcademicStreamsSection data={data} />}
          {section === 'subjects' && <AcademicSubjectsSection data={data} />}
          {section === 'enrollments' && <AcademicEnrollmentsSection data={data} />}
        </div>
      )}
    </AppShell>
  );
}
