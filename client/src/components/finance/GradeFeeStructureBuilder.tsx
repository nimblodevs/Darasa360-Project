import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Copy,
  Lock,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../ToastProvider.tsx';
import { apiFetch } from '../../lib/api.ts';

export type ItemApplicability = 'mandatory_all' | 'optional_opt_in' | 'new_admissions_only';
export type TrackStatus = 'published' | 'draft' | 'none';

export interface BuilderCampusOption {
  id: string;
  name: string;
  code: string;
}

export interface BuilderTermOption {
  id: string;
  name: string;
  sequenceOrder: number;
  isCurrent?: boolean;
}

interface WorkspaceVotehead {
  id: string;
  name: string;
  code: string;
  allocationPriority: number;
  isActive: boolean;
}

interface HydratedItem {
  id: string;
  voteheadId: string;
  voteheadName: string;
  voteheadCode: string;
  amount: number;
  isOptional: boolean;
  applicability: ItemApplicability;
  notes?: string | null;
}

interface HydratedStructure {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
  boardingType: 'day' | 'boarding';
  publishedAt: string | null;
  publishedBy?: string | null;
  totalMandatory: number;
  totalNewAdmissions?: number;
  totalOptional: number;
  totals?: {
    mandatoryAll: string;
    newAdmissionsOnly: string;
    optionalOptIn: string;
  };
  items: HydratedItem[];
}

interface GradeSummaryItem {
  gradeLevelId: string;
  name: string;
  code: string;
  sortOrder: number;
  dayStatus: TrackStatus;
  boardingStatus: TrackStatus;
}

interface GradeWorkspacePayload {
  campusId: string;
  academicTermId: string;
  gradeSummaryStrip: GradeSummaryItem[];
  voteheads: WorkspaceVotehead[];
  activeGrade: {
    gradeLevelId: string;
    gradeName: string;
    day: HydratedStructure | null;
    boarding: HydratedStructure | null;
  } | null;
  currency: string;
}

interface EditableItem {
  key: string;
  voteheadId: string;
  amount: string;
  applicability: ItemApplicability;
  notes: string;
}

interface EditableTrack {
  enabled: boolean;
  name: string;
  items: EditableItem[];
}

interface Props {
  campuses: BuilderCampusOption[];
  terms: BuilderTermOption[];
  canManage: boolean;
  canManageVoteheads: boolean;
  currencyFallback?: string;
  onStructureChanged?: () => void;
}

const APPLICABILITY_LABELS: Record<ItemApplicability, string> = {
  mandatory_all: 'Mandatory (All Students)',
  new_admissions_only: 'New Admissions Only',
  optional_opt_in: 'Optional (Opt-In)',
};

function makeKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function money(currency: string, value: number): string {
  return `${currency} ${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function toEditableItems(structure: HydratedStructure | null): EditableItem[] {
  if (!structure) return [];
  return structure.items.map((item) => ({
    key: item.id || makeKey(),
    voteheadId: item.voteheadId,
    amount: String(item.amount),
    applicability: item.applicability ?? (item.isOptional ? 'optional_opt_in' : 'mandatory_all'),
    notes: item.notes ?? '',
  }));
}

function computeTotals(items: EditableItem[]) {
  let mandatory = 0;
  let newAdmissions = 0;
  let optional = 0;
  for (const item of items) {
    const val = Number.parseFloat(item.amount);
    if (!Number.isFinite(val) || val <= 0) continue;
    const cents = Math.round(val * 100);
    if (item.applicability === 'mandatory_all') mandatory += cents;
    else if (item.applicability === 'new_admissions_only') newAdmissions += cents;
    else optional += cents;
  }
  return {
    mandatory: mandatory / 100,
    newAdmissions: newAdmissions / 100,
    optional: optional / 100,
  };
}

function statusDotClass(status: TrackStatus): string {
  if (status === 'published') return 'bg-emerald-500';
  if (status === 'draft') return 'bg-amber-400';
  return 'bg-slate-300 dark:bg-slate-600';
}

function gradeOverallBadge(day: TrackStatus, boarding: TrackStatus): {
  label: string;
  className: string;
} {
  if (day === 'published' && (boarding === 'published' || boarding === 'none')) {
    return {
      label: 'Published',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (boarding === 'published' && day === 'none') {
    return {
      label: 'Published',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (day === 'draft' || boarding === 'draft') {
    return {
      label: 'Draft',
      className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    };
  }
  if (day === 'published' || boarding === 'published') {
    return {
      label: 'Partial',
      className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    };
  }
  return {
    label: 'Not Set',
    className: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  };
}

function TrackStatusPill({ status }: { status: TrackStatus }) {
  if (status === 'published') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
        <Lock className="w-3 h-3" />
        Published
      </span>
    );
  }
  if (status === 'draft') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
        Draft
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
      Not Configured
    </span>
  );
}

export function GradeFeeStructureBuilder({
  campuses,
  terms,
  canManage,
  canManageVoteheads,
  currencyFallback = 'KES',
  onStructureChanged,
}: Props) {
  const { notify } = useToast();

  const [campusId, setCampusId] = useState<string>('');
  const [academicTermId, setAcademicTermId] = useState<string>('');
  const [selectedGradeId, setSelectedGradeId] = useState<string>('');
  const [workspace, setWorkspace] = useState<GradeWorkspacePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [dirty, setDirty] = useState<boolean>(false);

  const [dayDraft, setDayDraft] = useState<EditableTrack>({ enabled: true, name: '', items: [] });
  const [boardingDraft, setBoardingDraft] = useState<EditableTrack>({ enabled: false, name: '', items: [] });

  // Modals
  const [modal, setModal] = useState<null | 'copy-grade' | 'clone-term' | 'publish' | 'new-votehead'>(null);

  // Copy from Grade modal state
  const [copySourceGradeId, setCopySourceGradeId] = useState<string>('');
  const [copyDay, setCopyDay] = useState<boolean>(true);
  const [copyBoarding, setCopyBoarding] = useState<boolean>(true);
  const [copyOverwrite, setCopyOverwrite] = useState<boolean>(true);

  // Clone from Term modal state
  const [cloneSourceTermId, setCloneSourceTermId] = useState<string>('');
  const [clonePct, setClonePct] = useState<string>('0');
  const [cloneOverwrite, setCloneOverwrite] = useState<boolean>(true);

  // Publish modal state
  const [publishDay, setPublishDay] = useState<boolean>(true);
  const [publishBoarding, setPublishBoarding] = useState<boolean>(true);

  // Quick-add votehead modal state
  const [vhName, setVhName] = useState('');
  const [vhCode, setVhCode] = useState('');
  const [vhPriority, setVhPriority] = useState('10');

  useEffect(() => {
    if (!campusId && campuses[0]) {
      setCampusId(campuses[0].id);
    }
  }, [campusId, campuses]);

  useEffect(() => {
    if (!academicTermId && terms.length > 0) {
      const current = terms.find((t) => t.isCurrent) ?? terms[0];
      if (current) setAcademicTermId(current.id);
    }
  }, [academicTermId, terms]);

  const hydrateFromWorkspace = useCallback((payload: GradeWorkspacePayload) => {
    setWorkspace(payload);
    const active = payload.activeGrade;
    if (active) {
      setSelectedGradeId(active.gradeLevelId);
      setDayDraft({
        enabled: active.day ? true : !active.boarding,
        name: active.day?.name ?? '',
        items: toEditableItems(active.day),
      });
      setBoardingDraft({
        enabled: Boolean(active.boarding),
        name: active.boarding?.name ?? '',
        items: toEditableItems(active.boarding),
      });
    } else {
      setDayDraft({ enabled: true, name: '', items: [] });
      setBoardingDraft({ enabled: false, name: '', items: [] });
    }
    setDirty(false);
  }, []);

  const loadWorkspace = useCallback(
    async (opts?: { gradeLevelId?: string; keepEmptyGrade?: boolean }) => {
      if (!campusId || !academicTermId) return;
      setLoading(true);
      try {
        const gParam = opts?.gradeLevelId ? `&gradeLevelId=${encodeURIComponent(opts.gradeLevelId)}` : '';
        const res = await apiFetch<GradeWorkspacePayload>(
          `/v1/finance/fee-structures/grade-workspace?campusId=${encodeURIComponent(campusId)}&academicTermId=${encodeURIComponent(academicTermId)}${gParam}`
        );
        hydrateFromWorkspace(res);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load grade fee schedules.');
      } finally {
        setLoading(false);
      }
    },
    [academicTermId, campusId, hydrateFromWorkspace, notify]
  );

  useEffect(() => {
    if (campusId && academicTermId) {
      void loadWorkspace({ gradeLevelId: selectedGradeId || undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campusId, academicTermId]);

  const currency = workspace?.currency || currencyFallback;
  const activeVoteheads = useMemo(
    () => (workspace?.voteheads ?? []).filter((v) => v.isActive),
    [workspace?.voteheads]
  );

  const dayRecord = workspace?.activeGrade?.day ?? null;
  const boardingRecord = workspace?.activeGrade?.boarding ?? null;
  const dayLocked = dayRecord?.status === 'published';
  const boardingLocked = boardingRecord?.status === 'published';
  const dayStatus: TrackStatus = dayRecord ? (dayRecord.status === 'published' ? 'published' : 'draft') : 'none';
  const boardingStatus: TrackStatus = boardingRecord
    ? boardingRecord.status === 'published'
      ? 'published'
      : 'draft'
    : 'none';

  const dayTotals = useMemo(() => computeTotals(dayDraft.items), [dayDraft.items]);
  const boardingTotals = useMemo(() => computeTotals(boardingDraft.items), [boardingDraft.items]);

  const otherGrades = useMemo(
    () => (workspace?.gradeSummaryStrip ?? []).filter((g) => g.gradeLevelId !== selectedGradeId),
    [workspace?.gradeSummaryStrip, selectedGradeId]
  );
  const otherTerms = useMemo(
    () => terms.filter((t) => t.id !== academicTermId),
    [terms, academicTermId]
  );

  const handleSelectGrade = (gradeLevelId: string) => {
    if (gradeLevelId === selectedGradeId) return;
    setSelectedGradeId(gradeLevelId);
    void loadWorkspace({ gradeLevelId });
  };

  const updateItem = (
    track: 'day' | 'boarding',
    itemKey: string,
    patch: Partial<EditableItem>
  ) => {
    const setter = track === 'day' ? setDayDraft : setBoardingDraft;
    setter((prev) => ({
      ...prev,
      items: prev.items.map((row) => (row.key === itemKey ? { ...row, ...patch } : row)),
    }));
    setDirty(true);
  };

  const addItem = (track: 'day' | 'boarding') => {
    const current = track === 'day' ? dayDraft : boardingDraft;
    const usedIds = new Set(current.items.map((i) => i.voteheadId));
    const nextVh = activeVoteheads.find((v) => !usedIds.has(v.id)) ?? activeVoteheads[0];
    if (!nextVh) {
      notify('error', 'Create a votehead first before adding line items.');
      return;
    }
    if (usedIds.has(nextVh.id)) {
      notify('success', 'Every active votehead is already on this schedule.');
      return;
    }
    const setter = track === 'day' ? setDayDraft : setBoardingDraft;
    setter((prev) => ({
      ...prev,
      enabled: true,
      items: [
        ...prev.items,
        {
          key: makeKey(),
          voteheadId: nextVh.id,
          amount: '',
          applicability: 'mandatory_all',
          notes: '',
        },
      ],
    }));
    setDirty(true);
  };

  const removeItem = (track: 'day' | 'boarding', itemKey: string) => {
    const setter = track === 'day' ? setDayDraft : setBoardingDraft;
    setter((prev) => ({
      ...prev,
      items: prev.items.filter((row) => row.key !== itemKey),
    }));
    setDirty(true);
  };

  const handleSyncDayToBoarding = () => {
    if (boardingLocked) {
      notify('error', 'Published boarding structures cannot be modified.');
      return;
    }
    if (dayDraft.items.length === 0) {
      notify('error', 'Add at least one Day line item before syncing to Boarding.');
      return;
    }
    const cloned = dayDraft.items.map((row) => ({ ...row, key: makeKey() }));
    const existingIds = new Set(cloned.map((c) => c.voteheadId));
    const boardingVh = activeVoteheads.find(
      (v) => v.code.toUpperCase() === 'BRD' || v.name.toLowerCase().includes('boarding')
    );
    if (boardingVh && !existingIds.has(boardingVh.id)) {
      cloned.push({
        key: makeKey(),
        voteheadId: boardingVh.id,
        amount: '',
        applicability: 'mandatory_all',
        notes: '',
      });
    }
    setBoardingDraft((prev) => ({
      ...prev,
      enabled: true,
      items: cloned,
    }));
    setDirty(true);
    notify(
      'success',
      boardingVh && !existingIds.has(boardingVh.id)
        ? `Copied ${dayDraft.items.length} item(s) to Boarding and added ${boardingVh.name}.`
        : `Copied ${dayDraft.items.length} item(s) to Boarding.`
    );
  };

  const serializeTrack = (track: EditableTrack, label: string, locked: boolean) => {
    if (locked) {
      // Send empty payload safely; wait — API checks locked tracks only if mutated.
      // Passing enabled: true with unchanged items keeps published track untouched.
      return {
        enabled: true,
        name: track.name.trim() || undefined,
        items: track.items.map((row) => ({
          voteheadId: row.voteheadId,
          amount: Number.parseFloat(row.amount),
          applicability: row.applicability,
          notes: row.notes.trim() || null,
        })),
      };
    }
    if (!track.enabled) {
      return { enabled: false, items: [] };
    }
    const parsedItems = [];
    const seen = new Set<string>();
    for (const row of track.items) {
      if (!row.voteheadId) continue;
      if (seen.has(row.voteheadId)) {
        throw new Error(`${label} has a duplicate votehead. Keep only one line per votehead.`);
      }
      seen.add(row.voteheadId);
      const amt = Number.parseFloat(row.amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new Error(`Every line item in ${label} must have an amount greater than 0.`);
      }
      if (Math.abs(Math.round(amt * 100) - amt * 100) > 1e-6) {
        throw new Error(`${label} amounts can have at most 2 decimal places.`);
      }
      parsedItems.push({
        voteheadId: row.voteheadId,
        amount: amt,
        applicability: row.applicability,
        notes: row.notes.trim() || null,
      });
    }
    return {
      enabled: true,
      name: track.name.trim() || undefined,
      items: parsedItems,
    };
  };

  const handleSaveDrafts = async (): Promise<boolean> => {
    if (!campusId || !academicTermId || !selectedGradeId) return false;
    if (!dayDraft.enabled && !boardingDraft.enabled) {
      notify('error', 'At least one of Day Scholar or Boarding must remain enabled.');
      return false;
    }

    let dayPayload;
    let boardingPayload;
    try {
      dayPayload = serializeTrack(dayDraft, 'Day Scholar', dayLocked);
      boardingPayload = serializeTrack(boardingDraft, 'Boarding', boardingLocked);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Invalid fee line items.');
      return false;
    }

    setSaving(true);
    try {
      const updated = await apiFetch<GradeWorkspacePayload>('/v1/finance/fee-structures/by-grade', {
        method: 'PUT',
        body: JSON.stringify({
          campusId,
          academicTermId,
          gradeLevelId: selectedGradeId,
          day: dayPayload,
          boarding: boardingPayload,
        }),
      });
      hydrateFromWorkspace(updated);
      onStructureChanged?.();
      notify('success', `Saved ${updated.activeGrade?.gradeName ?? 'grade'} fee schedule.`);
      return true;
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save drafts.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openPublishModal = () => {
    setPublishDay(dayDraft.enabled && !dayLocked && dayStatus !== 'none');
    setPublishBoarding(boardingDraft.enabled && !boardingLocked && boardingStatus !== 'none');
    if (dirty) {
      // Let user publish what they're editing; save first on confirm
      setPublishDay(dayDraft.enabled && !dayLocked && dayDraft.items.length > 0);
      setPublishBoarding(boardingDraft.enabled && !boardingLocked && boardingDraft.items.length > 0);
    }
    setModal('publish');
  };

  const handlePublishConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const boardingTypes: Array<'day' | 'boarding'> = [];
    if (publishDay && !dayLocked) boardingTypes.push('day');
    if (publishBoarding && !boardingLocked) boardingTypes.push('boarding');
    if (boardingTypes.length === 0) {
      notify('error', 'Choose at least one unpublished track to publish.');
      return;
    }

    if (dirty) {
      const ok = await handleSaveDrafts();
      if (!ok) return;
    }

    setSaving(true);
    try {
      const updated = await apiFetch<GradeWorkspacePayload>('/v1/finance/fee-structures/by-grade/publish', {
        method: 'POST',
        body: JSON.stringify({
          campusId,
          academicTermId,
          gradeLevelId: selectedGradeId,
          boardingTypes,
        }),
      });
      hydrateFromWorkspace(updated);
      setModal(null);
      onStructureChanged?.();
      notify('success', 'Selected track(s) are now published and locked for billing integrity.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish grade fee structure.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyFromGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    const boardingTypes: Array<'day' | 'boarding'> = [];
    if (copyDay) boardingTypes.push('day');
    if (copyBoarding) boardingTypes.push('boarding');
    if (!copySourceGradeId || boardingTypes.length === 0) {
      notify('error', 'Choose a source grade and at least one track.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiFetch<GradeWorkspacePayload>('/v1/finance/fee-structures/copy-from-grade', {
        method: 'POST',
        body: JSON.stringify({
          campusId,
          academicTermId,
          sourceGradeLevelId: copySourceGradeId,
          targetGradeLevelId: selectedGradeId,
          boardingTypes,
          overwriteExistingDrafts: copyOverwrite,
        }),
      });
      hydrateFromWorkspace(updated);
      setModal(null);
      onStructureChanged?.();
      notify('success', 'Voteheads and amounts copied as draft.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to copy fee structure from grade.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloneFromTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number.parseFloat(clonePct);
    if (!cloneSourceTermId || !Number.isFinite(pct) || pct < -100 || pct > 500) {
      notify('error', 'Select a source term and enter a valid percentage between -100 and 500.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiFetch<GradeWorkspacePayload>('/v1/finance/fee-structures/clone-grade-term', {
        method: 'POST',
        body: JSON.stringify({
          campusId,
          sourceAcademicTermId: cloneSourceTermId,
          targetAcademicTermId: academicTermId,
          gradeLevelId: selectedGradeId,
          percentageAdjustment: pct,
          overwriteExistingDrafts: cloneOverwrite,
        }),
      });
      hydrateFromWorkspace(updated);
      setModal(null);
      onStructureChanged?.();
      notify(
        'success',
        pct === 0 ? 'Imported term fee structure as draft.' : `Imported with ${pct > 0 ? '+' : ''}${pct}% adjustment.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to clone fee structure from term.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateVotehead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vhName.trim() || !vhCode.trim()) return;
    setSaving(true);
    try {
      await apiFetch('/v1/finance/voteheads', {
        method: 'POST',
        body: JSON.stringify({
          name: vhName.trim(),
          code: vhCode.trim(),
          allocationPriority: Number.parseInt(vhPriority, 10) || 10,
          isActive: true,
        }),
      });
      setVhName('');
      setVhCode('');
      setVhPriority('10');
      setModal(null);
      notify('success', 'Votehead created and available immediately in line-item dropdowns.');
      await loadWorkspace({ gradeLevelId: selectedGradeId || undefined });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Check votehead name and unique code.');
    } finally {
      setSaving(false);
    }
  };

  const canSaveAnything = canManage && (!dayLocked || !boardingLocked);
  const canPublishAnything =
    canManage &&
    ((dayDraft.enabled && !dayLocked && (dayDraft.items.length > 0 || dayStatus === 'draft')) ||
      (boardingDraft.enabled && !boardingLocked && (boardingDraft.items.length > 0 || boardingStatus === 'draft')));

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:opacity-60 disabled:bg-slate-50 dark:disabled:bg-slate-800/60';
  const labelClass = 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1';

  const renderTrackCard = (track: 'day' | 'boarding') => {
    const isDay = track === 'day';
    const state = isDay ? dayDraft : boardingDraft;
    const record = isDay ? dayRecord : boardingRecord;
    const status = isDay ? dayStatus : boardingStatus;
    const locked = isDay ? dayLocked : boardingLocked;
    const totals = isDay ? dayTotals : boardingTotals;
    const editable = canManage && !locked && state.enabled;
    const title = isDay ? 'Day Scholar Schedule' : 'Boarding Schedule';
    const subtitle = isDay ? 'Tuition, meals & daily learner fees' : 'Tuition, accommodation & boarding fees';

    return (
      <div
        className={`rounded-xl border bg-white dark:bg-slate-900 flex flex-col overflow-hidden transition-colors ${
          locked
            ? 'border-emerald-200 dark:border-emerald-900/70'
            : state.enabled
              ? 'border-slate-200 dark:border-slate-800'
              : 'border-dashed border-slate-300 dark:border-slate-700 opacity-90'
        }`}
      >
        {/* Card Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
              <TrackStatusPill status={status} />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>

          {!isDay && canManage && !locked && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <span>{state.enabled ? 'Enabled' : 'Day-only (Off)'}</span>
              <input
                type="checkbox"
                checked={state.enabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setBoardingDraft((prev) => ({ ...prev, enabled }));
                  setDirty(true);
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
              />
            </label>
          )}
          {isDay && canManage && !locked && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <span>{state.enabled ? 'Enabled' : 'Disabled'}</span>
              <input
                type="checkbox"
                checked={state.enabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  setDayDraft((prev) => ({ ...prev, enabled }));
                  setDirty(true);
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
              />
            </label>
          )}
        </div>

        {/* Locked Guardrail Banner */}
        {locked && (
          <div className="px-4 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/60 flex items-start gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
            <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <span className="font-semibold">Locked after publish.</span> Amounts and items cannot be edited so historical invoices never drift. Use Credit Notes or Supplemental Invoices for mid-term changes.
              {record?.publishedAt && (
                <span className="block text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
                  Published {new Date(record.publishedAt).toLocaleString()}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Body */}
        {!state.enabled && !locked ? (
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center gap-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {isDay ? 'Day track disabled for this grade' : 'Boarding disabled (Day-only campus)'}
            </p>
            <p className="text-xs text-slate-500 max-w-xs">
              Toggle {isDay ? 'Day Scholar' : 'Boarding'} on above if this grade accepts {isDay ? 'day scholars' : 'boarders'}.
            </p>
            {!isDay && dayDraft.enabled && dayDraft.items.length > 0 && canManage && (
              <button
                type="button"
                onClick={handleSyncDayToBoarding}
                className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Enable & Copy from Day
              </button>
            )}
          </div>
        ) : (
          <div className="p-4 space-y-3 flex-1">
            {/* Optional custom schedule name */}
            <div>
              <label className={labelClass}>Schedule Name (optional)</label>
              <input
                type="text"
                disabled={!editable}
                value={state.name}
                onChange={(e) => {
                  const val = e.target.value;
                  (isDay ? setDayDraft : setBoardingDraft)((prev) => ({ ...prev, name: val }));
                  setDirty(true);
                }}
                placeholder={`${workspace?.activeGrade?.gradeName ?? 'Grade'} ${isDay ? 'Day' : 'Boarding'} — ${
                  terms.find((t) => t.id === academicTermId)?.name ?? 'Term'
                }`}
                className={inputClass}
              />
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Votehead Line Items ({state.items.length})
                </span>
                {!isDay && editable && dayDraft.items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSyncDayToBoarding}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    Sync from Day
                  </button>
                )}
              </div>

              {state.items.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500">
                  No line items yet. Add a votehead below or copy from another grade/term.
                </div>
              ) : (
                <div className="space-y-2">
                  {state.items.map((item) => {
                    const vhObj = workspace?.voteheads.find((v) => v.id === item.voteheadId);
                    return (
                      <div
                        key={item.key}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-2.5 space-y-2"
                      >
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-12 sm:col-span-5">
                            {editable ? (
                              <select
                                aria-label="Votehead"
                                value={item.voteheadId}
                                onChange={(e) => updateItem(track, item.key, { voteheadId: e.target.value })}
                                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30"
                              >
                                {(workspace?.voteheads ?? [])
                                  .filter((v) => v.isActive || v.id === item.voteheadId)
                                  .map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {v.code} — {v.name}
                                    </option>
                                  ))}
                              </select>
                            ) : (
                              <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                <span className="font-mono text-[10px] text-slate-500 mr-1.5">
                                  {vhObj?.code ?? ''}
                                </span>
                                {vhObj?.name ?? 'Votehead'}
                              </div>
                            )}
                          </div>

                          <div className="col-span-6 sm:col-span-3">
                            <div className="relative">
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                disabled={!editable}
                                aria-label="Amount"
                                value={item.amount}
                                onChange={(e) => updateItem(track, item.key, { amount: e.target.value })}
                                placeholder="0.00"
                                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 disabled:opacity-75"
                              />
                            </div>
                          </div>

                          <div className="col-span-5 sm:col-span-3">
                            <select
                              aria-label="Applicability"
                              disabled={!editable}
                              value={item.applicability}
                              onChange={(e) =>
                                updateItem(track, item.key, {
                                  applicability: e.target.value as ItemApplicability,
                                })
                              }
                              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 disabled:opacity-75"
                            >
                              <option value="mandatory_all">Mandatory</option>
                              <option value="new_admissions_only">New Admissions</option>
                              <option value="optional_opt_in">Optional</option>
                            </select>
                          </div>

                          <div className="col-span-1 flex justify-end">
                            {editable && (
                              <button
                                type="button"
                                onClick={() => removeItem(track, item.key)}
                                title="Remove line item"
                                aria-label="Remove line item"
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {(editable || item.notes.trim()) && (
                          <input
                            type="text"
                            maxLength={200}
                            disabled={!editable}
                            value={item.notes}
                            onChange={(e) => updateItem(track, item.key, { notes: e.target.value })}
                            placeholder={editable ? 'Optional note (e.g., Includes KPSEA registration)' : ''}
                            className="w-full rounded-md border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-[#228B22] bg-transparent px-2 py-1 text-[11px] text-slate-600 dark:text-slate-400 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {editable && (
                <button
                  type="button"
                  onClick={() => addItem(track)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Votehead Line
                </button>
              )}
            </div>
          </div>
        )}

        {/* Footer Totals */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Mandatory</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {money(currency, totals.mandatory)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">New Admits</p>
            <p className="font-mono font-semibold text-sky-700 dark:text-sky-400 mt-0.5">
              {money(currency, totals.newAdmissions)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Optional</p>
            <p className="font-mono font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
              {money(currency, totals.optional)}
            </p>
          </div>
        </div>
      </div>
    );
  };

  const previewAdjusted = useMemo(() => {
    const pct = Number.parseFloat(clonePct);
    if (!Number.isFinite(pct)) return 10000;
    return Math.round(10000 * (1 + pct / 100) * 100) / 100;
  }, [clonePct]);

  return (
    <div className="space-y-4">
      {/* Scope & Shortcut Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className={labelClass}>Campus</label>
            <select
              value={campusId}
              onChange={(e) => {
                setCampusId(e.target.value);
                setSelectedGradeId('');
              }}
              className={inputClass}
            >
              {campuses.length === 0 && <option value="">No campuses available</option>}
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className={labelClass}>Academic Term</label>
            <select
              value={academicTermId}
              onChange={(e) => setAcademicTermId(e.target.value)}
              className={inputClass}
            >
              {terms.length === 0 && <option value="">No terms available</option>}
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.isCurrent ? ' (Current)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4 flex flex-wrap items-center justify-start md:justify-end gap-2">
            {canManageVoteheads && (
              <button
                type="button"
                onClick={() => setModal('new-votehead')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Votehead
              </button>
            )}
            {canManage && selectedGradeId && (
              <>
                <button
                  type="button"
                  disabled={otherGrades.length === 0 || (dayLocked && boardingLocked)}
                  onClick={() => {
                    if (!copySourceGradeId && otherGrades[0]) {
                      setCopySourceGradeId(otherGrades[0].gradeLevelId);
                    }
                    setCopyDay(!dayLocked);
                    setCopyBoarding(!boardingLocked);
                    setModal('copy-grade');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Grade
                </button>
                <button
                  type="button"
                  disabled={otherTerms.length === 0 || (dayLocked && boardingLocked)}
                  onClick={() => {
                    if (!cloneSourceTermId && otherTerms[0]) {
                      setCloneSourceTermId(otherTerms[0].id);
                    }
                    setClonePct('0');
                    setModal('clone-term');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  Clone Term
                </button>
              </>
            )}
          </div>
        </div>

        {/* Grade Selector Strip */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Select Grade Level
            </span>
            <div className="flex items-center gap-3 text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> Published
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-400" /> Draft
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" /> Not Set
              </span>
            </div>
          </div>

          {!workspace || workspace.gradeSummaryStrip.length === 0 ? (
            <div className="text-xs text-slate-500 py-2">
              {loading ? 'Loading grades…' : 'No grade levels found for this school.'}
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {workspace.gradeSummaryStrip.map((grade) => {
                const isActive = grade.gradeLevelId === selectedGradeId;
                const badge = gradeOverallBadge(grade.dayStatus, grade.boardingStatus);
                return (
                  <button
                    key={grade.gradeLevelId}
                    type="button"
                    onClick={() => handleSelectGrade(grade.gradeLevelId)}
                    className={`shrink-0 rounded-lg border px-3 py-2 text-left transition-all min-w-[118px] ${
                      isActive
                        ? 'border-[#228B22] bg-[#228B22]/10 ring-2 ring-[#228B22]/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold truncate ${
                          isActive ? 'text-[#1B6E1B] dark:text-[#4ade80]' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {grade.name}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${badge.className}`}>
                        {badge.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-500" title={`Day: ${grade.dayStatus} · Boarding: ${grade.boardingStatus}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass(grade.dayStatus)}`} />
                        <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass(grade.boardingStatus)}`} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Editor */}
      {loading && !workspace ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Loading grade fee structure workspace…
        </div>
      ) : !workspace?.activeGrade ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Select a campus, academic term, and grade level to configure fees.
        </div>
      ) : (
        <>
          {/* Active Grade Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {workspace.activeGrade.gradeName}
              </h2>
              {dirty && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full">
                  <AlertCircle className="w-3 h-3" />
                  Unsaved changes
                </span>
              )}
              {!dirty && dayLocked && boardingLocked && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Both tracks published & locked
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManage && dayDraft.enabled && !boardingLocked && dayDraft.items.length > 0 && (
                <button
                  type="button"
                  onClick={handleSyncDayToBoarding}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Sync Day → Boarding
                </button>
              )}
              {canSaveAnything && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveDrafts()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80] bg-white dark:bg-slate-900 hover:bg-[#228B22]/10 text-xs font-semibold disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving…' : 'Save Drafts'}
                </button>
              )}
              {canPublishAnything && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={openPublishModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  Publish
                </button>
              )}
            </div>
          </div>

          {/* Side-by-Side Day & Boarding Editor */}
          <div className={`grid grid-cols-1 xl:grid-cols-2 gap-4 ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
            {renderTrackCard('day')}
            {renderTrackCard('boarding')}
          </div>

          {/* Applicability Legend */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Sparkles className="w-3.5 h-3.5 text-[#228B22]" /> Billing rules:
            </span>
            <span><strong>{APPLICABILITY_LABELS.mandatory_all}:</strong> billed every term to all students in the track.</span>
            <span><strong>{APPLICABILITY_LABELS.new_admissions_only}:</strong> billed once during the admission term (never re-billed).</span>
            <span><strong>{APPLICABILITY_LABELS.optional_opt_in}:</strong> billed only when opted in on the student profile.</span>
          </div>
        </>
      )}

      {/* Copy from Grade Modal */}
      {modal === 'copy-grade' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Copy from Another Grade</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCopyFromGrade(e)} className="p-5 space-y-4">
              <p className="text-xs text-slate-500">
                Imports voteheads, amounts, applicability, and notes into{' '}
                <strong className="text-slate-800 dark:text-slate-200">{workspace?.activeGrade?.gradeName}</strong> as drafts.
              </p>
              <div>
                <label className={labelClass}>Source Grade</label>
                <select
                  required
                  value={copySourceGradeId}
                  onChange={(e) => setCopySourceGradeId(e.target.value)}
                  className={inputClass}
                >
                  {otherGrades.map((g) => (
                    <option key={g.gradeLevelId} value={g.gradeLevelId}>
                      {g.name} (Day: {g.dayStatus}, Boarding: {g.boardingStatus})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <span className={labelClass}>Tracks to copy</span>
                <div className="flex items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={copyDay} disabled={dayLocked} onChange={(e) => setCopyDay(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                    Day {dayLocked ? '(locked)' : ''}
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" checked={copyBoarding} disabled={boardingLocked} onChange={(e) => setCopyBoarding(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                    Boarding {boardingLocked ? '(locked)' : ''}
                  </label>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={copyOverwrite} onChange={(e) => setCopyOverwrite(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                Overwrite existing draft items in target grade
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60">
                  {saving ? 'Copying…' : 'Copy as Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clone from Term Modal */}
      {modal === 'clone-term' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Clone from Previous Term</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCloneFromTerm(e)} className="p-5 space-y-4">
              <div>
                <label className={labelClass}>Source Academic Term</label>
                <select
                  required
                  value={cloneSourceTermId}
                  onChange={(e) => setCloneSourceTermId(e.target.value)}
                  className={inputClass}
                >
                  {otherTerms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Percentage Adjustment (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="-100"
                  max="500"
                  value={clonePct}
                  onChange={(e) => setClonePct(e.target.value)}
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Preview: {money(currency, 10000)} → <strong>{money(currency, previewAdjusted)}</strong>
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={cloneOverwrite} onChange={(e) => setCloneOverwrite(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                Overwrite existing draft items in target term
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60">
                  {saving ? 'Cloning…' : 'Clone as Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Publish Confirmation Modal */}
      {modal === 'publish' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Publish & Lock Fee Schedule</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handlePublishConfirm(e)} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Publishing locks the selected tracks so historical student invoices never drift. Subsequent adjustments must use Credit Notes or Supplemental Invoices.
              </p>
              <div className="space-y-2">
                {dayDraft.enabled && !dayLocked && (
                  <label className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs cursor-pointer">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={publishDay} onChange={(e) => setPublishDay(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                      Day Scholar Schedule
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">{money(currency, dayTotals.mandatory)}</span>
                  </label>
                )}
                {boardingDraft.enabled && !boardingLocked && (
                  <label className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs cursor-pointer">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={publishBoarding} onChange={(e) => setPublishBoarding(e.target.checked)} className="rounded border-slate-300 text-[#228B22]" />
                      Boarding Schedule
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">{money(currency, boardingTotals.mandatory)}</span>
                  </label>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60">
                  {saving ? 'Publishing…' : 'Confirm Publish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick-Add Votehead Modal */}
      {modal === 'new-votehead' && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Add School Votehead</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateVotehead(e)} className="p-5 space-y-4">
              <div>
                <label className={labelClass}>Votehead Name</label>
                <input
                  required
                  type="text"
                  value={vhName}
                  onChange={(e) => setVhName(e.target.value)}
                  placeholder="e.g. Caution Money"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Code</label>
                  <input
                    required
                    type="text"
                    value={vhCode}
                    onChange={(e) => setVhCode(e.target.value.toUpperCase())}
                    placeholder="CAU"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Allocation Priority</label>
                  <input
                    required
                    type="number"
                    min="1"
                    max="1000"
                    value={vhPriority}
                    onChange={(e) => setVhPriority(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60">
                  {saving ? 'Adding…' : 'Create Votehead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
