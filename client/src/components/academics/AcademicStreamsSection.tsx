import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  GraduationCap,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Split,
  Trash2,
} from 'lucide-react';
import type {
  BulkCreateResult,
  ClassRecord,
  SubjectCurriculumScope,
} from '@shared/types.ts';
import { ConfirmDialog } from '../ConfirmDialog.tsx';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';
import { useRouter } from '../../lib/router.tsx';
import {
  AcademicsField,
  AcademicsIconButton,
  AcademicsModalFooter,
  AcademicsModalShell,
  curriculumTextClass,
  statusTextClass,
  type AcademicsWorkspaceData,
} from './academicsShared.tsx';
import {
  formatBulkSummary,
  sanitizeCodeToken,
  streamCodeSuffix,
} from './academicsPresets.ts';

interface StreamGroup {
  key: string;
  name: string;
  classes: ClassRecord[];
  activeCount: number;
  inactiveCount: number;
  studentCount: number;
  totalCapacity: number;
  hasCapacity: boolean;
  gradeNames: string[];
  campusNames: string[];
  tracks: SubjectCurriculumScope[];
}

interface StreamDraftRow {
  rowKey: string;
  gradeLevelId: string;
  gradeName: string;
  campusId: string;
  campusName: string;
  name: string;
  code: string;
  capacity: number;
}

const QUICK_STREAM_NAMES = ['North', 'South', 'East', 'West', 'A', 'B', 'C', 'Blue', 'Red'];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceStreamToken(className: string, oldStream: string, newStream: string): string {
  const escaped = escapeRegExp(oldStream.trim());
  if (!escaped) return className;
  const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
  return className.replace(regex, newStream.trim());
}

export function AcademicStreamsSection({ data }: { data: AcademicsWorkspaceData }) {
  const { notify } = useToast();
  const { navigate } = useRouter();
  const {
    selectedSchoolId,
    overview,
    campuses,
    isStandalone,
    canManage,
    isInitialLoading,
    isRefreshing,
    loadAcademics,
  } = data;

  const [viewMode, setViewMode] = useState<'streams' | 'assignments'>(() => {
    try {
      return new URLSearchParams(window.location.search).get('view') === 'assignments'
        ? 'assignments'
        : 'streams';
    } catch {
      return 'streams';
    }
  });
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('stream') || '';
    } catch {
      return '';
    }
  });
  const [campusFilter, setCampusFilter] = useState<'ALL' | string>('ALL');
  const [assignmentStreamFilter, setAssignmentStreamFilter] = useState<
    'ALL' | 'UNASSIGNED' | string
  >('ALL');
  const [assignmentGradeFilter, setAssignmentGradeFilter] = useState<'ALL' | string>('ALL');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialStream, setCreateInitialStream] = useState('');
  const [renamingGroup, setRenamingGroup] = useState<StreamGroup | null>(null);
  const [editingAssignment, setEditingAssignment] = useState<ClassRecord | null>(null);
  const [streamStatusTarget, setStreamStatusTarget] = useState<{
    group: StreamGroup;
    nextStatus: ClassRecord['status'];
  } | null>(null);
  const [assignmentStatusTarget, setAssignmentStatusTarget] = useState<{
    cls: ClassRecord;
    nextStatus: ClassRecord['status'];
  } | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);

  const handleConfirmStreamStatus = async () => {
    if (!streamStatusTarget) return;
    const { group, nextStatus } = streamStatusTarget;
    const targets = group.classes.filter((c) => c.status !== nextStatus);
    if (targets.length === 0) {
      setStreamStatusTarget(null);
      return;
    }
    setTogglingStatus(true);
    try {
      const results = await Promise.allSettled(
        targets.map((cls) =>
          apiFetch(`/classes/${cls.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: nextStatus }),
          })
        )
      );
      const updated = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - updated;
      await loadAcademics();
      if (failed > 0) {
        notify('error', `Updated ${updated} class(es), ${failed} failed.`);
      } else {
        notify(
          'success',
          nextStatus === 'INACTIVE'
            ? `Stream "${group.name}" set to inactive (${updated} class${updated === 1 ? '' : 'es'} set to inactive).`
            : `Stream "${group.name}" reactivated (${updated} class${updated === 1 ? '' : 'es'} active).`
        );
        setStreamStatusTarget(null);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update stream status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleConfirmAssignmentStatus = async () => {
    if (!assignmentStatusTarget) return;
    const { cls, nextStatus } = assignmentStatusTarget;
    setTogglingStatus(true);
    try {
      await apiFetch(`/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadAcademics();
      notify(
        'success',
        nextStatus === 'INACTIVE'
          ? `Class "${cls.name}" set to inactive.`
          : `Class "${cls.name}" reactivated.`
      );
      setAssignmentStatusTarget(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update class status.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const gradeOrderById = useMemo(() => {
    const map = new Map<string, number>();
    for (const g of overview.gradeLevels) {
      map.set(g.id, g.sequenceOrder);
    }
    return map;
  }, [overview.gradeLevels]);

  const campusScopedClasses = useMemo(() => {
    if (isStandalone || campusFilter === 'ALL') return overview.classes;
    return overview.classes.filter((c) => c.campusId === campusFilter);
  }, [overview.classes, isStandalone, campusFilter]);

  const streamGroups = useMemo<StreamGroup[]>(() => {
    const buckets = new Map<string, ClassRecord[]>();
    const displayNames = new Map<string, string>();
    for (const cls of campusScopedClasses) {
      const trimmed = cls.streamName?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!displayNames.has(key)) displayNames.set(key, trimmed);
      const list = buckets.get(key) ?? [];
      list.push(cls);
      buckets.set(key, list);
    }

    const groups: StreamGroup[] = [];
    for (const [key, classes] of buckets.entries()) {
      const activeCount = classes.filter((c) => c.status === 'ACTIVE').length;
      const inactiveCount = classes.length - activeCount;
      const studentCount = classes.reduce((sum, c) => sum + (c.studentCount ?? 0), 0);
      const totalCapacity = classes.reduce((sum, c) => sum + (c.capacity ?? 0), 0);
      const hasCapacity = classes.some((c) => typeof c.capacity === 'number' && c.capacity > 0);

      const gradeEntries = new Map<string, { name: string; order: number }>();
      const campusSet = new Set<string>();
      const trackSet = new Set<SubjectCurriculumScope>();
      for (const cls of classes) {
        if (cls.gradeLevelName) {
          gradeEntries.set(cls.gradeLevelId, {
            name: cls.gradeLevelName,
            order: gradeOrderById.get(cls.gradeLevelId) ?? 999,
          });
        }
        if (cls.campusName) campusSet.add(cls.campusName);
        if (cls.curriculumCode) trackSet.add(cls.curriculumCode);
      }

      groups.push({
        key,
        name: displayNames.get(key) ?? key,
        classes,
        activeCount,
        inactiveCount,
        studentCount,
        totalCapacity,
        hasCapacity,
        gradeNames: Array.from(gradeEntries.values())
          .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
          .map((g) => g.name),
        campusNames: Array.from(campusSet).sort((a, b) => a.localeCompare(b)),
        tracks: Array.from(trackSet).sort((a, b) => a.localeCompare(b)),
      });
    }

    return groups.sort((a, b) => a.name.localeCompare(b.name));
  }, [campusScopedClasses, gradeOrderById]);

  const unassignedClassesCount = useMemo(
    () => campusScopedClasses.filter((c) => !c.streamName?.trim()).length,
    [campusScopedClasses]
  );

  const allStreamNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const cls of overview.classes) {
      const trimmed = cls.streamName?.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) map.set(key, trimmed);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [overview.classes]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) return streamGroups;
    return streamGroups.filter((group) => {
      if (group.name.toLowerCase().includes(normalizedQuery)) return true;
      if (group.gradeNames.some((g) => g.toLowerCase().includes(normalizedQuery))) return true;
      if (group.campusNames.some((c) => c.toLowerCase().includes(normalizedQuery))) return true;
      if (
        group.classes.some(
          (cls) =>
            cls.name.toLowerCase().includes(normalizedQuery) ||
            cls.code.toLowerCase().includes(normalizedQuery)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [streamGroups, normalizedQuery]);

  const filteredAssignments = useMemo(() => {
    return campusScopedClasses
      .filter((cls) => {
        if (assignmentGradeFilter !== 'ALL' && cls.gradeLevelId !== assignmentGradeFilter) {
          return false;
        }
        const trimmed = cls.streamName?.trim() ?? '';
        if (assignmentStreamFilter === 'UNASSIGNED') {
          if (trimmed) return false;
        } else if (assignmentStreamFilter !== 'ALL') {
          if (trimmed.toLowerCase() !== assignmentStreamFilter.toLowerCase()) return false;
        }
        if (normalizedQuery) {
          const hay = [
            trimmed || 'unassigned',
            cls.name,
            cls.code,
            cls.gradeLevelName ?? '',
            cls.campusName ?? '',
            cls.curriculumCode ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(normalizedQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const sa = (a.streamName?.trim() || 'zzzz').toLowerCase();
        const sb = (b.streamName?.trim() || 'zzzz').toLowerCase();
        if (sa !== sb) return sa.localeCompare(sb);
        const oa = gradeOrderById.get(a.gradeLevelId) ?? 999;
        const ob = gradeOrderById.get(b.gradeLevelId) ?? 999;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name);
      });
  }, [
    campusScopedClasses,
    assignmentGradeFilter,
    assignmentStreamFilter,
    normalizedQuery,
    gradeOrderById,
  ]);

  const openCreateModal = (initialStream = '') => {
    setCreateInitialStream(initialStream);
    setCreateModalOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Organize stream cohorts across grade levels, rename streams across linked classes, and assign unassigned classes.
        </p>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/app/academics/classes')}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            <span>View classes</span>
          </button>
          {canManage && (
            <button
              type="button"
              disabled={overview.gradeLevels.length === 0}
              onClick={() => openCreateModal('')}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add stream</span>
            </button>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Streams view"
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'streams'}
                onClick={() => setViewMode('streams')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'streams'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Streams ({streamGroups.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'assignments'}
                onClick={() => setViewMode('assignments')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'assignments'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Class Assignments ({campusScopedClasses.length})
              </button>
            </div>

            {!isStandalone && campuses.length > 1 && (
              <select
                aria-label="Filter by campus"
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All campuses</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {viewMode === 'assignments' && overview.gradeLevels.length > 0 && (
              <select
                aria-label="Filter assignments by grade level"
                value={assignmentGradeFilter}
                onChange={(e) => setAssignmentGradeFilter(e.target.value)}
                className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">All grades</option>
                {overview.gradeLevels.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.curriculumCode})
                  </option>
                ))}
              </select>
            )}

            {viewMode === 'assignments' &&
              (allStreamNames.length > 0 || unassignedClassesCount > 0) && (
                <select
                  aria-label="Filter assignments by stream"
                  value={assignmentStreamFilter}
                  onChange={(e) => setAssignmentStreamFilter(e.target.value)}
                  className="h-9 px-3 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All streams</option>
                  {allStreamNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  {unassignedClassesCount > 0 && <option value="UNASSIGNED">Unassigned</option>}
                </select>
              )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  viewMode === 'streams'
                    ? 'Search stream, grade, code…'
                    : 'Search class, stream, grade…'
                }
                aria-label="Search streams"
                className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#228B22]"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadAcademics()}
              disabled={isRefreshing}
              title="Refresh streams"
              aria-label="Refresh streams"
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Streams Grouped Table */}
        {viewMode === 'streams' ? (
          isInitialLoading ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading streams…
            </div>
          ) : filteredGroups.length === 0 ? (
            <div className="p-10 text-center">
              <Split className="w-7 h-7 text-slate-400 mx-auto" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {streamGroups.length === 0 ? 'No streams yet' : 'No matching streams'}
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {streamGroups.length === 0
                  ? overview.gradeLevels.length === 0
                    ? 'Create a grade level first, then add streams to generate stream cohorts.'
                    : 'Add a stream across one or more grade levels, or assign a stream to existing classes.'
                  : 'Try adjusting your search or campus filter.'}
              </p>
              {canManage && streamGroups.length === 0 && overview.gradeLevels.length > 0 && (
                <button
                  type="button"
                  onClick={() => openCreateModal('')}
                  className="mt-4 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add stream</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 sm:px-5 py-3">Stream</th>
                    <th className="px-4 py-3">Grade Levels</th>
                    <th className="px-4 py-3">Track</th>
                    {!isStandalone && <th className="px-4 py-3">Campuses</th>}
                    <th className="px-4 py-3 text-right">Classes</th>
                    <th className="px-4 py-3 text-right">Occupancy</th>
                    <th className="px-4 py-3">Status</th>
                    {canManage && <th className="px-4 sm:px-5 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredGroups.map((group) => {
                    const occupancyPct =
                      group.hasCapacity && group.totalCapacity > 0
                        ? Math.min(100, Math.round((group.studentCount / group.totalCapacity) * 100))
                        : null;
                    const statusLabel =
                      group.inactiveCount === 0
                        ? 'Active'
                        : group.activeCount === 0
                          ? 'Inactive'
                          : 'Mixed';
                    const statusTone =
                      group.inactiveCount === 0
                        ? 'ACTIVE'
                        : group.activeCount === 0
                          ? 'INACTIVE'
                          : 'MIXED';

                    return (
                      <tr
                        key={group.key}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="px-4 sm:px-5 py-3.5 align-middle">
                          <div className="font-display font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {group.name}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {group.classes
                              .slice(0, 3)
                              .map((c) => c.code)
                              .join(', ')}
                            {group.classes.length > 3 ? ` +${group.classes.length - 3}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <span className="text-xs text-slate-700 dark:text-slate-300">
                            {group.gradeNames.length > 0 ? group.gradeNames.join(', ') : '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                          {group.tracks.length > 0 ? (
                            <span className="text-xs">
                              {group.tracks.map((track, idx) => (
                                <React.Fragment key={track}>
                                  {idx > 0 && (
                                    <span className="text-slate-400 mx-1">·</span>
                                  )}
                                  <span className={curriculumTextClass(track)}>{track}</span>
                                </React.Fragment>
                              ))}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        {!isStandalone && (
                          <td className="px-4 py-3.5 align-middle">
                            <span className="text-xs text-slate-600 dark:text-slate-300">
                              {group.campusNames.length > 0 ? group.campusNames.join(', ') : '—'}
                            </span>
                          </td>
                        )}
                        <td className="px-4 py-3.5 align-middle text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {group.classes.length}
                        </td>
                        <td className="px-4 py-3.5 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex flex-col items-end gap-1 min-w-[96px]">
                            <span className="font-mono text-xs tabular-nums text-slate-800 dark:text-slate-200">
                              {group.studentCount}
                              {group.hasCapacity ? ` / ${group.totalCapacity}` : ''}
                            </span>
                            {occupancyPct !== null && (
                              <div className="w-24 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    occupancyPct >= 90
                                      ? 'bg-[#FF6347]'
                                      : 'bg-[#228B22] dark:bg-[#4ade80]'
                                  }`}
                                  style={{ width: `${occupancyPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                          <span className={`text-xs ${statusTextClass(statusTone)}`}>
                            {statusLabel}
                          </span>
                        </td>
                        {canManage && (
                          <td className="px-4 sm:px-5 py-3.5 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <AcademicsIconButton
                                label={`Assign ${group.name} to more grades`}
                                tone="primary"
                                onClick={() => openCreateModal(group.name)}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </AcademicsIconButton>
                              <AcademicsIconButton
                                label={`Edit stream ${group.name}`}
                                onClick={() => setRenamingGroup(group)}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </AcademicsIconButton>
                              <AcademicsIconButton
                                label={
                                  group.activeCount > 0
                                    ? `Deactivate stream ${group.name}`
                                    : `Reactivate stream ${group.name}`
                                }
                                tone={group.activeCount > 0 ? 'danger' : 'primary'}
                                onClick={() =>
                                  setStreamStatusTarget({
                                    group,
                                    nextStatus: group.activeCount > 0 ? 'INACTIVE' : 'ACTIVE',
                                  })
                                }
                              >
                                <Power className="w-3.5 h-3.5" />
                              </AcademicsIconButton>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          /* Flat Class Assignments View */
          isInitialLoading ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading class assignments…
            </div>
          ) : filteredAssignments.length === 0 ? (
            <div className="p-10 text-center">
              <GraduationCap className="w-7 h-7 text-slate-400 mx-auto" />
              <h3 className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                No matching class assignments
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try clearing your search or stream filter.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="px-4 sm:px-5 py-3">Stream</th>
                    <th className="px-4 py-3">Class Code</th>
                    <th className="px-4 py-3">Class Name</th>
                    <th className="px-4 py-3">Grade Level</th>
                    {!isStandalone && <th className="px-4 py-3">Campus</th>}
                    <th className="px-4 py-3 text-right">Occupancy</th>
                    <th className="px-4 py-3">Status</th>
                    {canManage && <th className="px-4 sm:px-5 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredAssignments.map((cls) => (
                    <tr
                      key={cls.id}
                      className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="px-4 sm:px-5 py-3 align-middle whitespace-nowrap">
                        {cls.streamName?.trim() ? (
                          <span className="font-medium text-slate-900 dark:text-slate-100 text-xs">
                            {cls.streamName.trim()}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 dark:text-slate-500">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 align-middle font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {cls.code}
                      </td>
                      <td className="px-4 py-3 align-middle text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {cls.name}
                      </td>
                      <td className="px-4 py-3 align-middle text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {cls.gradeLevelName ?? '—'}
                        {cls.curriculumCode && (
                          <span className={`ml-1.5 text-[11px] ${curriculumTextClass(cls.curriculumCode)}`}>
                            {cls.curriculumCode}
                          </span>
                        )}
                      </td>
                      {!isStandalone && (
                        <td className="px-4 py-3 align-middle text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {cls.campusName ?? '—'}
                        </td>
                      )}
                      <td className="px-4 py-3 align-middle text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {cls.studentCount ?? 0}
                        {cls.capacity ? ` / ${cls.capacity}` : ''}
                      </td>
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <span className={`text-xs ${statusTextClass(cls.status)}`}>
                          {cls.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="px-4 sm:px-5 py-3 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <AcademicsIconButton
                              label={`Edit stream for ${cls.name}`}
                              onClick={() => setEditingAssignment(cls)}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </AcademicsIconButton>
                            <AcademicsIconButton
                              label={
                                cls.status === 'ACTIVE'
                                  ? `Deactivate ${cls.name}`
                                  : `Reactivate ${cls.name}`
                              }
                              tone={cls.status === 'ACTIVE' ? 'danger' : 'primary'}
                              onClick={() =>
                                setAssignmentStatusTarget({
                                  cls,
                                  nextStatus: cls.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                                })
                              }
                            >
                              <Power className="w-3.5 h-3.5" />
                            </AcademicsIconButton>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* Footer prompt for unassigned classes */}
        {viewMode === 'streams' && unassignedClassesCount > 0 && (
          <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 dark:text-slate-400">
              <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                {unassignedClassesCount}
              </span>{' '}
              class{unassignedClassesCount === 1 ? ' is' : 'es are'} not yet assigned to a stream.
            </span>
            <button
              type="button"
              onClick={() => {
                setAssignmentStreamFilter('UNASSIGNED');
                setViewMode('assignments');
              }}
              className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Review unassigned</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}
      </section>

      {createModalOpen && selectedSchoolId && (
        <AddStreamModal
          schoolId={selectedSchoolId}
          initialStreamName={createInitialStream}
          data={data}
          onClose={() => setCreateModalOpen(false)}
          onSaved={loadAcademics}
        />
      )}

      {renamingGroup && (
        <RenameStreamModal
          group={renamingGroup}
          onClose={() => setRenamingGroup(null)}
          onSaved={loadAcademics}
        />
      )}

      {editingAssignment && (
        <EditClassStreamModal
          cls={editingAssignment}
          existingStreams={allStreamNames}
          onClose={() => setEditingAssignment(null)}
          onSaved={loadAcademics}
        />
      )}

      <ConfirmDialog
        open={Boolean(streamStatusTarget)}
        title={
          streamStatusTarget?.nextStatus === 'INACTIVE'
            ? `Deactivate stream "${streamStatusTarget.group.name}"`
            : `Reactivate stream "${streamStatusTarget?.group.name ?? ''}"`
        }
        description={
          streamStatusTarget?.nextStatus === 'INACTIVE'
            ? `Set ${streamStatusTarget.group.activeCount} active class${streamStatusTarget.group.activeCount === 1 ? '' : 'es'} in the "${streamStatusTarget.group.name}" stream to inactive? Existing enrollments and history are preserved and you can reactivate anytime.`
            : `Reactivate all ${streamStatusTarget?.group.inactiveCount ?? 0} inactive class${streamStatusTarget?.group.inactiveCount === 1 ? '' : 'es'} in the "${streamStatusTarget?.group.name ?? ''}" stream?`
        }
        confirmLabel={
          streamStatusTarget?.nextStatus === 'INACTIVE' ? 'Deactivate stream' : 'Reactivate stream'
        }
        destructive={streamStatusTarget?.nextStatus === 'INACTIVE'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmStreamStatus()}
        onCancel={() => setStreamStatusTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(assignmentStatusTarget)}
        title={
          assignmentStatusTarget?.nextStatus === 'INACTIVE'
            ? `Deactivate class "${assignmentStatusTarget.cls.name}"`
            : `Reactivate class "${assignmentStatusTarget?.cls.name ?? ''}"`
        }
        description={
          assignmentStatusTarget?.nextStatus === 'INACTIVE'
            ? `Mark "${assignmentStatusTarget.cls.name}" (${assignmentStatusTarget.cls.code}) as inactive? Historical records and enrollments will be preserved.`
            : `Reactivate "${assignmentStatusTarget?.cls.name ?? ''}" (${assignmentStatusTarget?.cls.code ?? ''}) so it is available for placements again?`
        }
        confirmLabel={
          assignmentStatusTarget?.nextStatus === 'INACTIVE' ? 'Deactivate' : 'Reactivate'
        }
        destructive={assignmentStatusTarget?.nextStatus === 'INACTIVE'}
        busy={togglingStatus}
        onConfirm={() => void handleConfirmAssignmentStatus()}
        onCancel={() => setAssignmentStatusTarget(null)}
      />
    </div>
  );
}

function AddStreamModal({
  schoolId,
  initialStreamName,
  data,
  onClose,
  onSaved,
}: {
  schoolId: string;
  initialStreamName: string;
  data: AcademicsWorkspaceData;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const { overview, campuses, isStandalone } = data;

  const [streamName, setStreamName] = useState(initialStreamName);
  const [defaultCapacity, setDefaultCapacity] = useState(35);
  const [trackFilter, setTrackFilter] = useState<'ALL' | SubjectCurriculumScope>('ALL');
  const [selectedGradeIds, setSelectedGradeIds] = useState<string[]>(() =>
    overview.gradeLevels.slice(0, 3).map((g) => g.id)
  );
  const [selectedCampusIds, setSelectedCampusIds] = useState<string[]>(() =>
    campuses.length > 0 ? [campuses[0].id] : []
  );
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(() => new Set());
  const [overrides, setOverrides] = useState<
    Record<string, Partial<Pick<StreamDraftRow, 'name' | 'code' | 'capacity'>>>
  >({});
  const [submitting, setSubmitting] = useState(false);

  const visibleGrades = useMemo(
    () =>
      (trackFilter === 'ALL'
        ? overview.gradeLevels
        : overview.gradeLevels.filter((g) => g.curriculumCode === trackFilter)
      )
        .slice()
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder),
    [overview.gradeLevels, trackFilter]
  );

  const existingKeys = useMemo(
    () =>
      new Set(overview.classes.map((c) => `${c.campusId}:${c.code.trim().toUpperCase()}`)),
    [overview.classes]
  );

  const effectiveCampuses = useMemo(
    () => (isStandalone ? campuses.slice(0, 1) : campuses.filter((c) => selectedCampusIds.includes(c.id))),
    [isStandalone, campuses, selectedCampusIds]
  );

  const trimmedStream = streamName.trim();

  const generatedRows = useMemo<StreamDraftRow[]>(() => {
    if (!trimmedStream) return [];
    const selectedGrades = overview.gradeLevels
      .filter((g) => selectedGradeIds.includes(g.id))
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

    const rows: StreamDraftRow[] = [];
    for (const campus of effectiveCampuses) {
      for (const grade of selectedGrades) {
        const rowKey = `${campus.id}:${grade.id}:${trimmedStream.toLowerCase()}`;
        if (excludedKeys.has(rowKey)) continue;
        const suffix = streamCodeSuffix(trimmedStream);
        const baseName = `${grade.name} ${trimmedStream}`;
        const baseCode = sanitizeCodeToken(suffix ? `${grade.code}-${suffix}` : grade.code);
        const patch = overrides[rowKey];
        rows.push({
          rowKey,
          gradeLevelId: grade.id,
          gradeName: grade.name,
          campusId: campus.id,
          campusName: campus.name,
          name: patch?.name ?? baseName,
          code: patch?.code ?? baseCode,
          capacity: patch?.capacity ?? defaultCapacity,
        });
      }
    }
    return rows;
  }, [
    trimmedStream,
    overview.gradeLevels,
    selectedGradeIds,
    effectiveCampuses,
    excludedKeys,
    overrides,
    defaultCapacity,
  ]);

  const statusByKey = useMemo(() => {
    const map = new Map<string, 'exists' | 'duplicate' | 'ok'>();
    const seen = new Set<string>();
    for (const row of generatedRows) {
      const code = sanitizeCodeToken(row.code);
      const dedupeKey = `${row.campusId}:${code}`;
      if (!code) {
        map.set(row.rowKey, 'ok');
      } else if (existingKeys.has(dedupeKey)) {
        map.set(row.rowKey, 'exists');
      } else if (seen.has(dedupeKey)) {
        map.set(row.rowKey, 'duplicate');
      } else {
        seen.add(dedupeKey);
        map.set(row.rowKey, 'ok');
      }
    }
    return map;
  }, [generatedRows, existingKeys]);

  const validItems = useMemo(
    () =>
      generatedRows
        .filter((r) => r.name.trim().length > 0 && sanitizeCodeToken(r.code).length > 0)
        .map((r) => ({
          gradeLevelId: r.gradeLevelId,
          ...(!isStandalone ? { campusId: r.campusId } : {}),
          name: r.name.trim(),
          streamName: trimmedStream,
          code: sanitizeCodeToken(r.code),
          capacity: r.capacity ? Math.max(1, Math.min(500, Number(r.capacity))) : null,
        })),
    [generatedRows, isStandalone, trimmedStream]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedStream) {
      notify('error', 'Enter a stream name.');
      return;
    }
    if (validItems.length === 0) {
      notify('error', 'Select at least one grade level and campus.');
      return;
    }
    setSubmitting(true);
    try {
      const result = await apiFetch<BulkCreateResult<ClassRecord>>(
        `/schools/${schoolId}/classes/bulk`,
        {
          method: 'POST',
          body: JSON.stringify({ items: validItems }),
        }
      );
      const { tone, message } = formatBulkSummary(result, 'stream class', 'stream classes');
      await onSaved();
      notify(tone, message);
      if (result.summary.failed === 0) onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create stream classes.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleGrade = (id: string) => {
    setExcludedKeys(new Set());
    setSelectedGradeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleCampus = (id: string) => {
    setExcludedKeys(new Set());
    setSelectedCampusIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <AcademicsModalShell
      title={initialStreamName ? `Assign "${initialStreamName}" to Grades` : 'Add Stream'}
      size="xl"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <AcademicsField label="Stream Name" required htmlFor="add-stream-name">
                  <input
                    id="add-stream-name"
                    type="text"
                    required
                    aria-required="true"
                    placeholder="e.g. East, Alpha, Blue"
                    value={streamName}
                    onChange={(e) => {
                      setExcludedKeys(new Set());
                      setStreamName(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                  />
                </AcademicsField>
              </div>
              <AcademicsField label="Capacity" htmlFor="add-stream-capacity">
                <input
                  id="add-stream-capacity"
                  type="number"
                  min={1}
                  max={500}
                  value={defaultCapacity}
                  onChange={(e) => setDefaultCapacity(Number(e.target.value) || 35)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                />
              </AcademicsField>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_STREAM_NAMES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setStreamName(preset);
                  }}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                    trimmedStream.toLowerCase() === preset.toLowerCase()
                      ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:border-[#228B22]/50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            {!isStandalone && campuses.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Target campus(es)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {campuses.map((c) => {
                    const active = selectedCampusIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => toggleCampus(c.id)}
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                          active
                            ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Grade levels ({selectedGradeIds.length})
              </label>
              <div className="flex items-center gap-2 text-[11px]">
                <select
                  aria-label="Filter grades by curriculum"
                  value={trackFilter}
                  onChange={(e) =>
                    setTrackFilter(e.target.value as 'ALL' | SubjectCurriculumScope)
                  }
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All</option>
                  <option value="CBE">CBE</option>
                  <option value="IGCSE">IGCSE</option>
                  <option value="SHARED">Shared</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setSelectedGradeIds(visibleGrades.map((g) => g.id));
                  }}
                  className="font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExcludedKeys(new Set());
                    setSelectedGradeIds([]);
                  }}
                  className="font-medium text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>
            <div className="max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg p-2 flex flex-wrap gap-1.5 bg-slate-50/40 dark:bg-slate-950/40">
              {visibleGrades.map((g) => {
                const active = selectedGradeIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGrade(g.id)}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                      active
                        ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                    }`}
                  >
                    {g.name}{' '}
                    <span className={`text-[10px] ${curriculumTextClass(g.curriculumCode)}`}>
                      ({g.curriculumCode})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Class preview ({generatedRows.length})
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Creates linked class records for this stream across selected grades.
            </span>
          </div>
          {generatedRows.length === 0 ? (
            <p className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
              Enter a stream name and select at least one grade level{!isStandalone ? ' and campus' : ''}.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Grade</th>
                    {!isStandalone && <th className="px-3 py-2">Campus</th>}
                    <th className="px-3 py-2">Class Name</th>
                    <th className="px-3 py-2 w-32">Code</th>
                    <th className="px-3 py-2 w-24">Capacity</th>
                    <th className="px-3 py-2 w-24">Check</th>
                    <th className="px-2 py-2 w-10" aria-label="Remove" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {generatedRows.map((row) => {
                    const status = statusByKey.get(row.rowKey) ?? 'ok';
                    return (
                      <tr
                        key={row.rowKey}
                        className={
                          status !== 'ok' ? 'bg-amber-50/60 dark:bg-amber-950/20' : undefined
                        }
                      >
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.gradeName}
                        </td>
                        {!isStandalone && (
                          <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {row.campusName}
                          </td>
                        )}
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            aria-label="Class name"
                            value={row.name}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: { ...prev[row.rowKey], name: e.target.value },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            aria-label="Class code"
                            value={row.code}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: {
                                  ...prev[row.rowKey],
                                  code: e.target.value.toUpperCase(),
                                },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={1}
                            max={500}
                            aria-label="Capacity"
                            value={row.capacity}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.rowKey]: {
                                  ...prev[row.rowKey],
                                  capacity: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full px-2 py-1 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          {status === 'exists' ? (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Exists
                            </span>
                          ) : status === 'duplicate' ? (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Duplicate
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-[#228B22] dark:text-[#4ade80]">
                              Ready
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExcludedKeys((prev) => {
                                const next = new Set(prev);
                                next.add(row.rowKey);
                                return next;
                              })
                            }
                            aria-label="Exclude class"
                            className="p-1 text-slate-400 hover:text-[#FF6347] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <AcademicsModalFooter
          submitting={submitting}
          submitLabel={`Create ${validItems.length} class${validItems.length === 1 ? '' : 'es'}`}
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}

function RenameStreamModal({
  group,
  onClose,
  onSaved,
}: {
  group: StreamGroup;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [newName, setNewName] = useState(group.name);
  const [updateClassNames, setUpdateClassNames] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const trimmed = newName.trim();
  const previewChanges = useMemo(() => {
    if (!trimmed) return [];
    return group.classes.map((cls) => ({
      id: cls.id,
      code: cls.code,
      oldClassName: cls.name,
      nextClassName: updateClassNames
        ? replaceStreamToken(cls.name, group.name, trimmed)
        : cls.name,
    }));
  }, [group.classes, group.name, trimmed, updateClassNames]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) {
      notify('error', 'Enter a new stream name.');
      return;
    }
    setSubmitting(true);
    try {
      const results = await Promise.allSettled(
        previewChanges.map((item) =>
          apiFetch(`/classes/${item.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              streamName: trimmed,
              ...(item.nextClassName !== item.oldClassName ? { name: item.nextClassName } : {}),
            }),
          })
        )
      );
      const updated = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - updated;
      await onSaved();
      if (failed > 0) {
        notify('error', `Updated ${updated} class(es), ${failed} failed.`);
      } else {
        notify('success', `Renamed stream "${group.name}" to "${trimmed}" (${updated} class${updated === 1 ? '' : 'es'}).`);
        onClose();
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to rename stream.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AcademicsModalShell title={`Rename Stream · ${group.name}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Updates the stream name across{' '}
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {group.classes.length}
          </span>{' '}
          linked class{group.classes.length === 1 ? '' : 'es'}.
        </p>

        <AcademicsField label="New Stream Name" required htmlFor="rename-stream-input">
          <input
            id="rename-stream-input"
            type="text"
            required
            aria-required="true"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          />
        </AcademicsField>

        <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={updateClassNames}
            onChange={(e) => setUpdateClassNames(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-[#228B22] focus:ring-[#228B22]"
          />
          <span>
            Also replace <span className="font-medium">&ldquo;{group.name}&rdquo;</span> inside
            linked class names
          </span>
        </label>

        {previewChanges.length > 0 && (
          <div className="max-h-44 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {previewChanges.map((item) => (
              <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-3">
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {item.code}
                </span>
                <span className="truncate text-slate-700 dark:text-slate-300">
                  {item.oldClassName !== item.nextClassName ? (
                    <>
                      <span className="text-slate-400 line-through mr-1.5">
                        {item.oldClassName}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {item.nextClassName}
                      </span>
                    </>
                  ) : (
                    item.oldClassName
                  )}
                </span>
              </div>
            ))}
          </div>
        )}

        <AcademicsModalFooter
          submitting={submitting}
          submitLabel="Rename stream"
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}

function EditClassStreamModal({
  cls,
  existingStreams,
  onClose,
  onSaved,
}: {
  cls: ClassRecord;
  existingStreams: string[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { notify } = useToast();
  const [streamName, setStreamName] = useState(cls.streamName ?? '');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const nextStream = streamName.trim() || null;
      await apiFetch(`/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ streamName: nextStream }),
      });
      await onSaved();
      notify(
        'success',
        nextStream
          ? `Assigned "${cls.name}" to stream "${nextStream}".`
          : `Removed stream assignment from "${cls.name}".`
      );
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update stream assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AcademicsModalShell title={`Stream Assignment · ${cls.code}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="text-xs text-slate-600 dark:text-slate-400">
          Class: <span className="font-medium text-slate-900 dark:text-slate-100">{cls.name}</span>
          {cls.gradeLevelName ? ` · ${cls.gradeLevelName}` : ''}
        </div>

        <AcademicsField label="Stream" optional htmlFor="assign-class-stream">
          <input
            id="assign-class-stream"
            type="text"
            list="darasa-stream-options"
            placeholder="Leave blank to unassign"
            value={streamName}
            onChange={(e) => setStreamName(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          />
          <datalist id="darasa-stream-options">
            {existingStreams.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </AcademicsField>

        {existingStreams.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {existingStreams.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setStreamName(name)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
                  streamName.trim().toLowerCase() === name.toLowerCase()
                    ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:border-[#228B22]/50'
                }`}
              >
                {name}
              </button>
            ))}
            {streamName.trim() && (
              <button
                type="button"
                onClick={() => setStreamName('')}
                className="px-2 py-0.5 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#FF6347]"
              >
                Clear
              </button>
            )}
          </div>
        )}

        <AcademicsModalFooter
          submitting={submitting}
          submitLabel="Save assignment"
          onCancel={onClose}
        />
      </form>
    </AcademicsModalShell>
  );
}
