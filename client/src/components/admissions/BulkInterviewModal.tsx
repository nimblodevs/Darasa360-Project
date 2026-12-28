import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, Search, Users } from 'lucide-react';
import type {
  ApplicantWithDetails,
  BulkInterviewAssignmentMode,
  BulkInterviewDistribution,
  BulkScheduleInterviewResult,
  InterviewFacilitatorOption,
} from '@shared/types.ts';
import { apiFetch } from '../../lib/api.ts';
import { DatePicker } from '../DatePicker.tsx';
import { FormFieldLabel } from '../FormFieldLabel.tsx';
import { FormModal } from '../FormModal.tsx';
import { TimePicker, type TimePickerPreset } from '../TimePicker.tsx';
import { useToast } from '../ToastProvider.tsx';

const INTERVIEW_TIME_PRESETS: TimePickerPreset[] = [
  { label: '08:00', value: '08:00' },
  { label: '08:30', value: '08:30' },
  { label: '09:00', value: '09:00' },
  { label: '10:00', value: '10:00' },
  { label: '11:00', value: '11:00' },
  { label: '14:00', value: '14:00' },
];

const SLOT_DURATION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Same time for all' },
  { value: '15', label: '15 min per slot' },
  { value: '20', label: '20 min per slot' },
  { value: '30', label: '30 min per slot' },
  { value: '45', label: '45 min per slot' },
  { value: '60', label: '60 min per slot' },
];

function formatMinutesOffset(dateStr: string, startTime: string, addMinutes: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = startTime.split(':').map(Number);
  const baseMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  const end = new Date(baseMs + addMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(end.getUTCHours())}:${pad(end.getUTCMinutes())}`;
  const endDate = `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
  return endDate === dateStr ? time : `${endDate} ${time}`;
}

export interface BulkInterviewModalProps {
  open: boolean;
  schoolId: string;
  selectedApplicants: ApplicantWithDetails[];
  onClose: () => void;
  onSuccess: (result: BulkScheduleInterviewResult) => void;
}

export function BulkInterviewModal({
  open,
  schoolId,
  selectedApplicants,
  onClose,
  onSuccess,
}: BulkInterviewModalProps) {
  const { notify } = useToast();

  const [facilitators, setFacilitators] = useState<InterviewFacilitatorOption[]>([]);
  const [loadingFacilitators, setLoadingFacilitators] = useState(false);
  const [search, setSearch] = useState('');
  const [branchOnly, setBranchOnly] = useState(false);

  const [selectedFacilitatorIds, setSelectedFacilitatorIds] = useState<string[]>([]);
  const [interviewLocation, setInterviewLocation] = useState('');
  const [interviewDate, setInterviewDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [slotDuration, setSlotDuration] = useState('20');
  const [mode, setMode] = useState<BulkInterviewAssignmentMode>('REPLACE');
  const [distribution, setDistribution] = useState<BulkInterviewDistribution>('ALL_SELECTED');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const sharedCampusId = useMemo(() => {
    const ids = new Set(selectedApplicants.map((a) => a.campusId).filter(Boolean));
    return ids.size === 1 ? Array.from(ids)[0] : null;
  }, [selectedApplicants]);

  const sharedCampusName = useMemo(() => {
    if (!sharedCampusId) return null;
    return selectedApplicants.find((a) => a.campusId === sharedCampusId)?.campusName ?? null;
  }, [selectedApplicants, sharedCampusId]);

  const gradeSummary = useMemo(() => {
    const grades = Array.from(
      new Set(selectedApplicants.map((a) => a.targetGradeLevel).filter(Boolean))
    );
    if (grades.length === 1) return grades[0];
    if (grades.length === 2) return `${grades[0]}, ${grades[1]}`;
    if (grades.length > 2) return `${grades.length} grades`;
    return '';
  }, [selectedApplicants]);

  const alreadyScheduledCount = useMemo(
    () => selectedApplicants.filter((a) => a.status === 'INTERVIEW_SCHEDULED').length,
    [selectedApplicants]
  );

  // Reset form fields cleanly each time modal opens
  useEffect(() => {
    if (!open) return;
    setSearch('');
    setSelectedFacilitatorIds([]);
    setInterviewLocation('');
    setInterviewDate('');
    setStartTime('09:00');
    setSlotDuration('20');
    setMode('REPLACE');
    setDistribution('ALL_SELECTED');
    setComment('');
    setBranchOnly(false);
  }, [open]);

  // Load eligible facilitators with live scheduled interview workload
  useEffect(() => {
    if (!open || !schoolId) return;
    let active = true;
    setLoadingFacilitators(true);
    const params = new URLSearchParams();
    if (branchOnly && sharedCampusId) {
      params.set('campusId', sharedCampusId);
    }
    const qs = params.toString();
    apiFetch<{ facilitators: InterviewFacilitatorOption[] }>(
      `/schools/${schoolId}/interview-facilitators${qs ? `?${qs}` : ''}`
    )
      .then((res) => {
        if (!active) return;
        setFacilitators(res.facilitators ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setFacilitators([]);
        notify(
          'error',
          err instanceof Error ? err.message : 'Unable to load interview facilitators.'
        );
      })
      .finally(() => {
        if (active) setLoadingFacilitators(false);
      });
    return () => {
      active = false;
    };
  }, [open, schoolId, branchOnly, sharedCampusId, notify]);

  const visibleFacilitators = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return facilitators;
    return facilitators.filter(
      (f) =>
        f.fullName.toLowerCase().includes(q) ||
        f.roleLabel.toLowerCase().includes(q) ||
        (f.designation ?? '').toLowerCase().includes(q) ||
        (f.campusName ?? '').toLowerCase().includes(q) ||
        f.email.toLowerCase().includes(q)
    );
  }, [facilitators, search]);

  const toggleFacilitator = (id: string) => {
    setSelectedFacilitatorIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 12) {
        notify('error', 'You can select up to 12 facilitators at a time.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const schedulePreview = useMemo(() => {
    const appCount = selectedApplicants.length;
    const facCount = selectedFacilitatorIds.length;
    const parts: string[] = [
      `${appCount} ${appCount === 1 ? 'applicant' : 'applicants'}`,
    ];

    if (facCount > 0) {
      if (distribution === 'ROUND_ROBIN' && facCount > 1) {
        const perLow = Math.floor(appCount / facCount);
        const perHigh = Math.ceil(appCount / facCount);
        const load = perLow === perHigh ? `${perLow} each` : `${perLow}–${perHigh} each`;
        parts.push(`Round-robin across ${facCount} teachers (${load})`);
      } else {
        parts.push(
          facCount === 1 ? '1 facilitator' : `Panel of ${facCount} facilitators`
        );
      }
    }

    if (!interviewDate) {
      parts.push('Keeping existing dates');
    } else if (!startTime) {
      parts.push(`On ${interviewDate}`);
    } else if (!slotDuration) {
      parts.push(`${interviewDate} at ${startTime} (same slot)`);
    } else {
      const minutes = Number(slotDuration);
      const maxSlotsPerQueue =
        distribution === 'ROUND_ROBIN' && facCount > 1
          ? Math.ceil(appCount / facCount)
          : appCount;
      const lastStart = formatMinutesOffset(
        interviewDate,
        startTime,
        Math.max(0, maxSlotsPerQueue - 1) * minutes
      );
      const queueLabel =
        distribution === 'ROUND_ROBIN' && facCount > 1 ? ' per teacher' : ' sequential';
      parts.push(
        maxSlotsPerQueue <= 1
          ? `${interviewDate} at ${startTime}`
          : `${startTime}–${lastStart} (${minutes}m slots${queueLabel})`
      );
    }

    return parts.join(' · ');
  }, [
    selectedApplicants.length,
    selectedFacilitatorIds.length,
    distribution,
    interviewDate,
    startTime,
    slotDuration,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFacilitatorIds.length === 0) {
      notify('error', 'Select at least one teacher or facilitator.');
      return;
    }
    const location = interviewLocation.trim();
    if (!location) {
      notify('error', 'Please enter the interview location or room.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        applicantIds: selectedApplicants.map((a) => a.id),
        interviewFacilitatorIds: selectedFacilitatorIds,
        interviewLocation: location,
        mode,
        distribution: selectedFacilitatorIds.length > 1 ? distribution : 'ALL_SELECTED',
        comment: comment.trim() || null,
      };
      if (interviewDate) {
        payload.interviewDate = interviewDate;
        if (startTime) {
          payload.startTime = startTime;
          if (slotDuration) {
            payload.slotDurationMinutes = Number(slotDuration);
          }
        }
      }

      const result = await apiFetch<BulkScheduleInterviewResult>(
        `/schools/${schoolId}/applicants/bulk-schedule-interview`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      onSuccess(result);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Unable to bulk-assign interview facilitators.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormModal
      open={open}
      title="Bulk assign interview facilitator"
      subtitle={`${selectedApplicants.length} selected${gradeSummary ? ` · ${gradeSummary}` : ''}`}
      maxWidthClass="max-w-2xl"
      busy={submitting}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Live Impact Summary */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 flex items-start gap-2.5">
          <CalendarClock className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
              {schedulePreview}
            </p>
            {alreadyScheduledCount > 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                {alreadyScheduledCount}{' '}
                {alreadyScheduledCount === 1 ? 'applicant is' : 'applicants are'} already
                scheduled — existing facilitators will be{' '}
                {mode === 'APPEND' ? 'kept and merged' : 'replaced'}.
              </p>
            )}
          </div>
        </div>

        {/* Facilitator Selector */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FormFieldLabel
              label="Interview facilitator(s)"
              required
              meta={
                selectedFacilitatorIds.length > 0
                  ? `${selectedFacilitatorIds.length} selected`
                  : undefined
              }
            />
            {sharedCampusId && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={branchOnly}
                  onChange={(e) => setBranchOnly(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#228B22] focus:ring-[#228B22]"
                />
                <span>{sharedCampusName ? `${sharedCampusName} only` : 'Same branch only'}</span>
              </label>
            )}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search teachers, admins, or branch..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
            />
          </div>

          <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950">
            {loadingFacilitators ? (
              <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Loading eligible facilitators…
              </div>
            ) : visibleFacilitators.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {search.trim()
                  ? 'No facilitators match your search.'
                  : 'No active Teachers or Admins found in this scope.'}
              </div>
            ) : (
              visibleFacilitators.map((f) => {
                const checked = selectedFacilitatorIds.includes(f.id);
                const workload = f.assignedInterviewCount ?? 0;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => toggleFacilitator(f.id)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                      checked
                        ? 'bg-[#228B22]/5 dark:bg-[#228B22]/15'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4 h-4 rounded border inline-flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#228B22] border-[#228B22] text-white'
                            : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {f.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {f.roleLabel}
                          {f.designation ? ` · ${f.designation}` : ''}
                          {f.campusName ? ` · ${f.campusName}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                      {workload} scheduled
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Assignment Mode & Distribution */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <FormFieldLabel label="Existing facilitators" />
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => setMode('REPLACE')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === 'REPLACE'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Replace existing
              </button>
              <button
                type="button"
                onClick={() => setMode('APPEND')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === 'APPEND'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Add to existing
              </button>
            </div>
          </div>

          <div>
            <FormFieldLabel
              label="Teacher distribution"
              meta={selectedFacilitatorIds.length <= 1 ? 'Select 2+ to split' : undefined}
            />
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                disabled={selectedFacilitatorIds.length <= 1}
                onClick={() => setDistribution('ALL_SELECTED')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                  distribution === 'ALL_SELECTED' || selectedFacilitatorIds.length <= 1
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Panel (all)
              </button>
              <button
                type="button"
                disabled={selectedFacilitatorIds.length <= 1}
                onClick={() => setDistribution('ROUND_ROBIN')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                  distribution === 'ROUND_ROBIN' && selectedFacilitatorIds.length > 1
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Round-robin
              </button>
            </div>
          </div>
        </div>

        {/* Location */}
        <div>
          <FormFieldLabel htmlFor="bulk-int-loc" label="Interview location / room" required />
          <input
            id="bulk-int-loc"
            type="text"
            required
            maxLength={160}
            value={interviewLocation}
            onChange={(e) => setInterviewLocation(e.target.value)}
            placeholder="e.g. Grade 6 Wing — Room 12, or Online (Google Meet)"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
          />
        </div>

        {/* Date, Start Time, and Slot Duration */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <FormFieldLabel label="Interview date" optional />
            <DatePicker
              value={interviewDate}
              ariaLabel="Interview date"
              placeholder="Keep existing"
              onChange={(val) => setInterviewDate(val)}
            />
          </div>
          <div>
            <FormFieldLabel label="Start time" optional />
            <TimePicker
              value={interviewDate ? startTime : ''}
              disabled={!interviewDate}
              clearable
              minuteStep={5}
              presets={INTERVIEW_TIME_PRESETS}
              placeholder={interviewDate ? 'Select time' : 'Pick date first'}
              ariaLabel="Interview start time"
              onChange={(val) => setStartTime(val)}
            />
          </div>
          <div>
            <FormFieldLabel htmlFor="bulk-int-duration" label="Slot pacing" optional />
            <select
              id="bulk-int-duration"
              disabled={!interviewDate || !startTime}
              value={slotDuration}
              onChange={(e) => setSlotDuration(e.target.value)}
              className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 disabled:text-slate-400"
            >
              {SLOT_DURATION_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Notes */}
        <div>
          <FormFieldLabel htmlFor="bulk-int-note" label="Scheduling notes" optional />
          <textarea
            id="bulk-int-note"
            rows={2}
            maxLength={800}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Documents to bring, assessment room instructions, or interviewer notes..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <Users className="w-3.5 h-3.5" />
            <span>Logged to each applicant&apos;s timeline &amp; audit trail</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || selectedFacilitatorIds.length === 0}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 transition-colors"
            >
              {submitting
                ? 'Scheduling…'
                : `Schedule ${selectedApplicants.length} ${
                    selectedApplicants.length === 1 ? 'interview' : 'interviews'
                  }`}
            </button>
          </div>
        </div>
      </form>
    </FormModal>
  );
}
