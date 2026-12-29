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
import {
  PageHeader,
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SELECT,
} from '../components/PageHeader.tsx';
import { AcademicClassesSection } from '../components/academics/AcademicClassesSection.tsx';
import { AcademicCurriculaSection } from '../components/academics/AcademicCurriculaSection.tsx';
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
        <div className="space-y-6">
          <PageHeader title={meta.title} subtitle={meta.subtitle} icon={Calendar} />
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-10 text-center">
            <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              No school selected
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Create an organization and school first in Schools to configure academic years, terms, and curricula.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={selectedSchool.name}
            subtitle={`${selectedSchool.code ? `${selectedSchool.code} · ` : ''}${
              selectedSchool.operatingModel === 'MULTI_CAMPUS' ? 'Multi-Campus' : 'Standalone'
            } · ${meta.subtitle}`}
            logoUrl={selectedSchool.logoUrl}
            logoAlt={`${selectedSchool.name} logo`}
            initials={schoolInitials}
            actions={
              schools.length > 1 || (canManage && selectedSchoolId && (section === 'overview' || isEmpty)) ? (
                <>
                  {schools.length > 1 && (
                    <select
                      aria-label="Select school"
                      value={selectedSchoolId}
                      onChange={(e) => setSelectedSchoolId(e.target.value)}
                      className={PAGE_HEADER_SELECT}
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
                      className={PAGE_HEADER_PRIMARY_BTN}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${seeding ? 'animate-spin' : ''}`} />
                      <span>{seeding ? 'Loading…' : 'Load sample CBE & IGCSE'}</span>
                    </button>
                  )}
                </>
              ) : undefined
            }
            footer={
              section === 'overview' ? (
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
              ) : undefined
            }
          />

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
        </div>
      )}
    </AppShell>
  );
}
