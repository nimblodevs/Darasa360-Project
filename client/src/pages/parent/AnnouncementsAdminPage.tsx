import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileSignature, Megaphone, Plus, RefreshCw, Users } from 'lucide-react';
import type { AnnouncementCategory, CampusRecord } from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { PageHeader, PAGE_HEADER_PRIMARY_BTN } from '../../components/PageHeader.tsx';
import { FormModal } from '../../components/FormModal.tsx';
import { FormFieldLabel } from '../../components/FormFieldLabel.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { DatePicker } from '../../components/ui/index.ts';
import { useAuth } from '../../lib/authContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  createAdminAnnouncement,
  fetchAdminAnnouncements,
  fetchAnnouncementAcknowledgments,
  formatAnnouncementCategory,
  type AdminAnnouncementSummary,
  type AdminAnnouncementTrackerPayload,
} from './parentApi.ts';

interface GradeOption {
  id: string;
  name: string;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

export function AnnouncementsAdminPage() {
  const { activeContext } = useAuth();
  const { notify } = useToast();

  const schoolId = activeContext?.schoolId ?? null;

  const [loading, setLoading] = useState(true);
  const [announcements, setAnnouncements] = useState<AdminAnnouncementSummary[]>([]);
  const [campuses, setCampuses] = useState<CampusRecord[]>([]);
  const [grades, setGrades] = useState<GradeOption[]>([]);

  // Publish modal
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('trip_consent');
  const [campusId, setCampusId] = useState('');
  const [targetGradeId, setTargetGradeId] = useState('');
  const [requiresAcknowledgment, setRequiresAcknowledgment] = useState(true);
  const [consentDeadline, setConsentDeadline] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  // Tracker modal
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [trackerData, setTrackerData] = useState<AdminAnnouncementTrackerPayload | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [annRes, campusRes, acadRes] = await Promise.all([
        fetchAdminAnnouncements(),
        schoolId
          ? apiFetch<{ campuses: CampusRecord[] }>(`/schools/${schoolId}/campuses`).catch(() => ({
              campuses: [],
            }))
          : Promise.resolve({ campuses: [] }),
        schoolId
          ? apiFetch<{ gradeLevels?: GradeOption[] }>(`/schools/${schoolId}/academics`).catch(
              () => ({ gradeLevels: [] })
            )
          : Promise.resolve({ gradeLevels: [] }),
      ]);
      setAnnouncements(annRes.announcements);
      setCampuses(campusRes.campuses);
      setGrades(acadRes.gradeLevels ?? []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load circulars.');
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateBusy(true);
    try {
      await createAdminAnnouncement({
        campusId: campusId || null,
        targetGradeId: targetGradeId || null,
        title: title.trim(),
        body: body.trim(),
        category,
        requiresAcknowledgment,
        consentDeadline: consentDeadline
          ? new Date(`${consentDeadline}T23:59:59.000Z`).toISOString()
          : null,
      });
      notify('success', 'Circular published to targeted families.');
      setCreateOpen(false);
      setTitle('');
      setBody('');
      setConsentDeadline('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish circular.');
    } finally {
      setCreateBusy(false);
    }
  };

  const openTracker = async (announcementId: string) => {
    setTrackerOpen(true);
    setTrackerLoading(true);
    setTrackerData(null);
    try {
      const res = await fetchAnnouncementAcknowledgments(announcementId);
      setTrackerData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load consent tracker.');
      setTrackerOpen(false);
    } finally {
      setTrackerLoading(false);
    }
  };

  return (
    <AppShell title="Circulars & Digital Consent">
      <div className="space-y-6">
        <PageHeader
          eyebrow="School-Wide & Campus Communications"
          title="Circulars & Digital Consent"
          subtitle="Publish campus or grade-scoped notices and monitor digital signatures from parents."
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadData()}
                className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Plus className="w-4 h-4" />
                <span>Publish Circular</span>
              </button>
            </div>
          }
        />

        {loading ? (
          <LoadingState label="Loading circulars..." />
        ) : announcements.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
            <Megaphone className="w-8 h-8 text-[#228B22] mx-auto" />
            <p className="text-sm font-medium">No circulars published yet.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {announcements.map((ann) => (
              <article
                key={ann.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                        {formatAnnouncementCategory(ann.category)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300">
                        {ann.campusName} · {ann.targetGradeName}
                      </span>
                      {ann.requiresAcknowledgment && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 font-semibold">
                          Consent Required
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-display font-semibold">{ann.title}</h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => void openTracker(ann.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <FileSignature className="w-3.5 h-3.5 text-[#228B22]" />
                    <span>View Consent ({ann.acknowledgmentCount})</span>
                  </button>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {ann.body}
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                  <span>Published: {ann.publishedAt.slice(0, 10)}</span>
                  {ann.consentDeadline && <span>Deadline: {ann.consentDeadline.slice(0, 10)}</span>}
                  <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                    Granted: {ann.consentGrantedCount}
                  </span>
                  {ann.consentDeclinedCount > 0 && (
                    <span className="text-rose-600 font-medium">
                      Declined: {ann.consentDeclinedCount}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Create Circular Modal */}
      <FormModal
        open={createOpen}
        title="Publish School Circular / Consent Form"
        subtitle="Target an entire school, a specific campus, or a single grade level."
        busy={createBusy}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handlePublish} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="ann-title" label="Circular Title" required />
            <input
              id="ann-title"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Grade 7 Nairobi National Park Science Trip Consent"
              className={INPUT_CLASS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="ann-cat" label="Category" required />
              <select
                id="ann-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}
                className={INPUT_CLASS}
              >
                <option value="trip_consent">Trip Consent</option>
                <option value="urgent">Urgent Notice</option>
                <option value="fee_notice">Fee Notice</option>
                <option value="academic">Academic Update</option>
                <option value="general">General Circular</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="ann-deadline" label="Consent Deadline" optional />
              <DatePicker
                id="ann-deadline"
                size="lg"
                clearable
                value={consentDeadline}
                onChange={setConsentDeadline}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="ann-campus" label="Target Campus" optional />
              <select
                id="ann-campus"
                value={campusId}
                onChange={(e) => setCampusId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">All Campuses</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="ann-grade" label="Target Grade" optional />
              <select
                id="ann-grade"
                value={targetGradeId}
                onChange={(e) => setTargetGradeId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">All Grades</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <FormFieldLabel htmlFor="ann-body" label="Message Body" required />
            <textarea
              id="ann-body"
              required
              minLength={5}
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write clear instructions and details for parents..."
              className={INPUT_CLASS}
            />
          </div>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
            <span>Require parent digital signature / acknowledgment</span>
            <input
              type="checkbox"
              checked={requiresAcknowledgment}
              onChange={(e) => setRequiresAcknowledgment(e.target.checked)}
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {createBusy ? 'Publishing…' : 'Publish Circular'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Consent Summary Tracker Modal */}
      <FormModal
        open={trackerOpen}
        title={trackerData ? `Consent Tracker · ${trackerData.announcement.title}` : 'Consent Tracker'}
        maxWidthClass="max-w-2xl"
        onClose={() => setTrackerOpen(false)}
      >
        {trackerLoading || !trackerData ? (
          <LoadingState label="Loading parent acknowledgments..." />
        ) : (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-3">
                <div className="text-slate-500">Targeted Students</div>
                <div className="text-lg font-mono font-semibold">{trackerData.totals.targetedStudents}</div>
              </div>
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-3">
                <div className="text-emerald-700 dark:text-emerald-300">Signed</div>
                <div className="text-lg font-mono font-semibold text-emerald-800 dark:text-emerald-200">
                  {trackerData.totals.acknowledgedStudents}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3">
                <div className="text-amber-700 dark:text-amber-300">Pending</div>
                <div className="text-lg font-mono font-semibold text-amber-800 dark:text-amber-200">
                  {trackerData.totals.pendingStudents}
                </div>
              </div>
              <div className="rounded-xl bg-teal-50 dark:bg-teal-950/40 p-3">
                <div className="text-teal-700 dark:text-teal-300">Granted / Declined</div>
                <div className="text-lg font-mono font-semibold">
                  {trackerData.totals.consentGranted} / {trackerData.totals.consentDeclined}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                <CheckCircle2 className="w-4 h-4 text-[#228B22]" />
                <span>Signed Acknowledgments ({trackerData.acknowledgments.length})</span>
              </div>
              {trackerData.acknowledgments.length === 0 ? (
                <p className="text-slate-500">No signatures recorded yet.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
                  {trackerData.acknowledgments.map((a) => (
                    <div key={a.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <strong>{a.studentName}</strong> ({a.admissionNumber}) · Signed by{' '}
                        <em>{a.signedByName}</em>
                      </div>
                      <span
                        className={`font-semibold ${
                          a.consentGranted === false ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {a.consentGranted === true
                          ? 'Consent Granted'
                          : a.consentGranted === false
                            ? 'Declined'
                            : 'Acknowledged'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                <Users className="w-4 h-4 text-amber-600" />
                <span>Awaiting Signature ({trackerData.missingStudents.length})</span>
              </div>
              {trackerData.missingStudents.length === 0 ? (
                <p className="text-emerald-700">All targeted students have acknowledged.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
                  {trackerData.missingStudents.map((m) => (
                    <span
                      key={m.studentId}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60"
                    >
                      {m.studentName} ({m.admissionNumber})
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </FormModal>
    </AppShell>
  );
}
