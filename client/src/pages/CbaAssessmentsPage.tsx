import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpenCheck,
  Download,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import {
  Button,
  EmptyState,
  Field,
  InfoCard,
  Input,
  SearchableSelect,
  SectionCard,
  Select,
  StatusText,
  INPUT_CLS,
} from '../components/ui/index.ts';
import { apiFetch, apiFetchBlob, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type AssessmentType = 'PROJECT' | 'PRACTICAL' | 'WRITTEN_TEST' | 'PORTFOLIO' | 'OBSERVATION';
type PerformanceLevel = 'EE' | 'ME' | 'AE' | 'BE';

interface CbaDistribution {
  EE: number;
  ME: number;
  AE: number;
  BE: number;
  totalScored: number;
  averagePercentage: number;
}

interface CbaAssessmentWithStats {
  id: string;
  schoolId: string;
  gradeLevel: string;
  academicYear: string;
  term: string;
  learningArea: string;
  assessmentType: AssessmentType;
  outOf: number;
  title: string | null;
  createdAt: string;
  distribution: CbaDistribution;
}

interface CbaScoreRecord {
  id: string;
  assessmentId: string;
  studentId: string;
  assessmentNumber: string | null;
  studentName: string | null;
  score: number;
  percentage: number;
  performanceLevel: PerformanceLevel;
  remarks: string | null;
}

interface StudentOption {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
}

function computeBand(score: number, outOf: number): PerformanceLevel {
  const pct = outOf > 0 ? (score / outOf) * 100 : 0;
  if (pct >= 80) return 'EE';
  if (pct >= 60) return 'ME';
  if (pct >= 40) return 'AE';
  return 'BE';
}

export function CbaAssessmentsPage() {
  const { activeContext, hasPermission } = useAuth();
  const { notify } = useToast();
  const schoolId = activeContext?.schoolId ?? '';
  const canManage = hasPermission('academic.manage') || hasPermission('academic.coursework.manage');

  const [assessments, setAssessments] = useState<CbaAssessmentWithStats[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState({
    gradeLevel: 'Grade 8',
    academicYear: String(new Date().getUTCFullYear()),
    term: 'Term 1',
    learningArea: 'Integrated Science',
    assessmentType: 'PROJECT' as AssessmentType,
    outOf: '100',
    title: '',
  });

  const [activeAssessment, setActiveAssessment] = useState<CbaAssessmentWithStats | null>(null);
  const [scores, setScores] = useState<CbaScoreRecord[]>([]);
  const [scoreForm, setScoreForm] = useState({
    studentId: '',
    studentName: '',
    assessmentNumber: '',
    score: '',
    remarks: '',
  });

  const loadData = useCallback(async () => {
    if (!schoolId) return;
    setLoading(true);
    setError(null);
    try {
      const [cbaRes, stRes] = await Promise.all([
        apiFetch<{ assessments: CbaAssessmentWithStats[] }>(`/v1/academics/cba/schools/${schoolId}`),
        apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students`).catch(() => ({
          items: [] as StudentOption[],
        })),
      ]);
      setAssessments(Array.isArray(cbaRes.assessments) ? cbaRes.assessments : []);
      setStudents(Array.isArray(stRes.items) ? stRes.items : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load KNEC CBA assessments.';
      setError(msg);
      notify('error', msg);
    } finally {
      setLoading(false);
    }
  }, [schoolId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredAssessments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return assessments;
    return assessments.filter(
      (a) =>
        a.learningArea.toLowerCase().includes(q) ||
        a.gradeLevel.toLowerCase().includes(q) ||
        (a.title ?? '').toLowerCase().includes(q) ||
        a.term.toLowerCase().includes(q)
    );
  }, [assessments, searchQuery]);

  const studentOptions = useMemo(
    () =>
      students.map((s) => ({
        value: s.id,
        label: `${s.firstName} ${s.lastName}`,
        meta: s.admissionNumber,
      })),
    [students]
  );

  const summary = useMemo(() => {
    let scored = 0;
    let eeMe = 0;
    let weightedPct = 0;
    for (const a of assessments) {
      scored += a.distribution.totalScored;
      eeMe += a.distribution.EE + a.distribution.ME;
      weightedPct += a.distribution.averagePercentage * a.distribution.totalScored;
    }
    return {
      totalAssessments: assessments.length,
      totalScored: scored,
      eeMeCount: eeMe,
      avgPct: scored > 0 ? Math.round((weightedPct / scored) * 10) / 10 : 0,
    };
  }, [assessments]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId) return;
    setBusy(true);
    try {
      await apiFetch(`/v1/academics/cba/schools/${schoolId}`, {
        method: 'POST',
        body: JSON.stringify({
          gradeLevel: form.gradeLevel.trim(),
          academicYear: form.academicYear.trim(),
          term: form.term.trim(),
          learningArea: form.learningArea.trim(),
          assessmentType: form.assessmentType,
          outOf: Number(form.outOf) || 100,
          title: form.title.trim() || null,
        }),
      });
      notify('success', 'CBA assessment created.');
      setShowCreateModal(false);
      setForm({ ...form, title: '' });
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not create assessment.');
    } finally {
      setBusy(false);
    }
  };

  const openScoresModal = async (assessment: CbaAssessmentWithStats) => {
    if (!schoolId) return;
    setActiveAssessment(assessment);
    setBusy(true);
    try {
      const res = await apiFetch<{ scores: CbaScoreRecord[] }>(
        `/v1/academics/cba/schools/${schoolId}/${assessment.id}/scores`
      );
      setScores(Array.isArray(res.scores) ? res.scores : []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load scores.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !activeAssessment) return;
    const rawScore = Number(scoreForm.score);
    if (Number.isNaN(rawScore) || rawScore < 0 || rawScore > activeAssessment.outOf) {
      notify('error', `Score must be between 0 and ${activeAssessment.outOf}.`);
      return;
    }
    if (!scoreForm.studentId.trim()) {
      notify('error', 'Select a student or enter a student ID.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/v1/academics/cba/schools/${schoolId}/${activeAssessment.id}/scores`, {
        method: 'POST',
        body: JSON.stringify({
          scores: [
            {
              studentId: scoreForm.studentId.trim(),
              studentName: scoreForm.studentName.trim() || null,
              assessmentNumber: scoreForm.assessmentNumber.trim() || null,
              score: rawScore,
              remarks: scoreForm.remarks.trim() || null,
            },
          ],
        }),
      });
      notify('success', 'Learner score saved.');
      setScoreForm({ studentId: '', studentName: '', assessmentNumber: '', score: '', remarks: '' });
      const res = await apiFetch<{ scores: CbaScoreRecord[] }>(
        `/v1/academics/cba/schools/${schoolId}/${activeAssessment.id}/scores`
      );
      setScores(Array.isArray(res.scores) ? res.scores : []);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save score.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = async (assessment: CbaAssessmentWithStats) => {
    if (!schoolId) return;
    try {
      const { blob, filename } = await apiFetchBlob(
        `/v1/academics/cba/schools/${schoolId}/${assessment.id}/export/knec-csv`
      );
      const slug = `${assessment.gradeLevel}_${assessment.learningArea}_${assessment.term}`.replace(
        /[^a-zA-Z0-9_-]+/g,
        '_'
      );
      downloadBlob(blob, filename || `knec_cba_${slug.toLowerCase()}.csv`);
      notify('success', 'KNEC CBA register exported.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <AppShell title="KNEC CBA Assessments" breadcrumb="Academics / KNEC CBA">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Capture School-Based Assessment (SBA) scores for CBC projects, practicals, and portfolios with automatic EE, ME, AE, and BE band calculation and KNEC CSV exports.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              loading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadData()}
            >
              Refresh
            </Button>
            {canManage && (
              <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowCreateModal(true)}>
                New Assessment
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <InfoCard label="Assessments" value={summary.totalAssessments} icon={BookOpenCheck} />
          <InfoCard label="Learners scored" value={summary.totalScored} icon={Users} />
          <InfoCard
            label="Exceeding / Meeting"
            value={summary.eeMeCount}
            icon={Award}
            tone="positive"
          />
          <InfoCard label="Average score" value={`${summary.avgPct}%`} icon={BarChart3} />
        </div>

        <div className="relative max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search learning area, grade, or term..."
            className={`${INPUT_CLS} pl-9`}
          />
        </div>

        {error && (
          <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <SectionCard bodyClassName="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-4 font-medium">Assessment & learning area</th>
                <th className="py-3 px-4 font-medium">Grade / term</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium text-right">Out of</th>
                <th className="py-3 px-4 font-medium">Bands (EE · ME · AE · BE)</th>
                <th className="py-3 px-4 font-medium text-right">Average</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && assessments.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="py-4 px-4">
                      <div className="h-5 rounded bg-slate-100 dark:bg-slate-800 darasa-skeleton" />
                    </td>
                  </tr>
                ))
              ) : filteredAssessments.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={BookOpenCheck}
                      title="No CBA assessments recorded yet"
                      description="Create a project, practical, or portfolio assessment to begin scoring learners."
                      actionLabel={canManage && assessments.length === 0 ? 'Create First Assessment' : undefined}
                      actionIcon={<Plus className="h-3.5 w-3.5" />}
                      onAction={canManage && assessments.length === 0 ? () => setShowCreateModal(true) : undefined}
                    />
                  </td>
                </tr>
              ) : (
                filteredAssessments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {a.title || a.learningArea}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {a.learningArea}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {a.gradeLevel} · {a.term} · {a.academicYear}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {a.assessmentType.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {a.outOf}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                      {a.distribution.EE} · {a.distribution.ME} · {a.distribution.AE} · {a.distribution.BE}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {a.distribution.totalScored > 0 ? `${a.distribution.averagePercentage.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void openScoresModal(a)}
                          className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          {canManage ? 'Score Learners' : 'View Scores'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExportCsv(a)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" /> CSV
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SectionCard>
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-modal-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                New KNEC CBA Assessment
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              <Field label="Assessment Title">
                <Input
                  placeholder="e.g. Term 1 Water Filtration Project"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Learning Area" required>
                  <Input
                    required
                    value={form.learningArea}
                    onChange={(e) => setForm({ ...form, learningArea: e.target.value })}
                  />
                </Field>
                <Field label="Grade Level" required>
                  <Input
                    required
                    value={form.gradeLevel}
                    onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Year" required>
                  <Input
                    required
                    mono
                    value={form.academicYear}
                    onChange={(e) => setForm({ ...form, academicYear: e.target.value })}
                  />
                </Field>
                <Field label="Term">
                  <Select
                    value={form.term}
                    onChange={(e) => setForm({ ...form, term: e.target.value })}
                  >
                    <option value="Term 1">Term 1</option>
                    <option value="Term 2">Term 2</option>
                    <option value="Term 3">Term 3</option>
                  </Select>
                </Field>
                <Field label="Out Of" required>
                  <Input
                    required
                    mono
                    type="number"
                    min="1"
                    value={form.outOf}
                    onChange={(e) => setForm({ ...form, outOf: e.target.value })}
                  />
                </Field>
              </div>
              <Field label="Assessment Type">
                <Select
                  value={form.assessmentType}
                  onChange={(e) =>
                    setForm({ ...form, assessmentType: e.target.value as AssessmentType })
                  }
                >
                  <option value="PROJECT">Project</option>
                  <option value="PRACTICAL">Practical</option>
                  <option value="WRITTEN_TEST">Written Test</option>
                  <option value="PORTFOLIO">Portfolio</option>
                  <option value="OBSERVATION">Observation</option>
                </Select>
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={busy}>
                  Create Assessment
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeAssessment && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 animate-modal-in space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {activeAssessment.title || activeAssessment.learningArea}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeAssessment.learningArea} · {activeAssessment.gradeLevel} · {activeAssessment.term} {activeAssessment.academicYear} · Out of {activeAssessment.outOf}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveAssessment(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {canManage && (
              <form
                onSubmit={(e) => void handleRecordScore(e)}
                className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-3"
              >
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Add or update learner score
                </p>
                {students.length > 0 ? (
                  <SearchableSelect
                    required
                    options={studentOptions}
                    value={scoreForm.studentId}
                    placeholder={`Select student (${students.length} available)`}
                    searchPlaceholder="Search by name or admission number…"
                    onChange={(val, opt) =>
                      setScoreForm({
                        ...scoreForm,
                        studentId: val,
                        studentName: opt?.label ?? '',
                        assessmentNumber: opt?.meta ?? '',
                      })
                    }
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      required
                      placeholder="Student ID"
                      value={scoreForm.studentId}
                      onChange={(e) => setScoreForm({ ...scoreForm, studentId: e.target.value })}
                    />
                    <Input
                      placeholder="Student Name"
                      value={scoreForm.studentName}
                      onChange={(e) => setScoreForm({ ...scoreForm, studentName: e.target.value })}
                    />
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3">
                  <Input
                    placeholder="KNEC Assess. No."
                    value={scoreForm.assessmentNumber}
                    onChange={(e) =>
                      setScoreForm({ ...scoreForm, assessmentNumber: e.target.value })
                    }
                  />
                  <Input
                    required
                    mono
                    type="number"
                    min="0"
                    max={activeAssessment.outOf}
                    step="0.5"
                    placeholder={`Score (0-${activeAssessment.outOf})`}
                    value={scoreForm.score}
                    onChange={(e) => setScoreForm({ ...scoreForm, score: e.target.value })}
                  />
                  <Button type="submit" size="lg" loading={busy} className="w-full">
                    Save Score
                    {scoreForm.score !== ''
                      ? ` (${computeBand(Number(scoreForm.score) || 0, activeAssessment.outOf)})`
                      : ''}
                  </Button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Learner</th>
                    <th className="py-2 px-3 font-medium">Assess. No.</th>
                    <th className="py-2 px-3 font-medium text-right">Raw</th>
                    <th className="py-2 px-3 font-medium text-right">%</th>
                    <th className="py-2 pl-3 font-medium">Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {scores.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        No scores captured yet.
                      </td>
                    </tr>
                  ) : (
                    scores.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 text-slate-900 dark:text-slate-100">
                          {s.studentName || s.studentId}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500">
                          {s.assessmentNumber ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {s.score}/{activeAssessment.outOf}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {s.percentage.toFixed(1)}%
                        </td>
                        <td className="py-2.5 pl-3">
                          <StatusText
                            status={s.performanceLevel}
                            label={s.performanceLevel}
                            mono
                          />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => void handleExportCsv(activeAssessment)}
              >
                Export KNEC CSV
              </Button>
              <Button onClick={() => setActiveAssessment(null)}>Done</Button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
