import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  GraduationCap,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  GuardianDetail,
  GuardianRelationship,
  LinkableStudentOption,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

interface SchoolRef {
  id: string;
  name: string;
  code: string;
  organizationId: string;
}

interface PendingStudentLink {
  student: LinkableStudentOption;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
}

const RELATIONSHIP_OPTIONS: Array<{ value: GuardianRelationship; label: string }> = [
  { value: 'MOTHER', label: 'Mother' },
  { value: 'FATHER', label: 'Father' },
  { value: 'GUARDIAN', label: 'Guardian' },
  { value: 'SPONSOR', label: 'Sponsor' },
  { value: 'OTHER', label: 'Other' },
];

export function AddGuardianPage() {
  const { activeContext } = useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [schools, setSchools] = useState<SchoolRef[]>([]);
  const [schoolId, setSchoolId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [occupation, setOccupation] = useState('');

  // Cross-school student search & links
  const [studentQuery, setStudentQuery] = useState('');
  const [studentResults, setStudentResults] = useState<LinkableStudentOption[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);
  const [pendingLinks, setPendingLinks] = useState<PendingStudentLink[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch<{ schools: SchoolRef[] }>('/guardians?limit=1&offset=0');
        if (cancelled) return;
        const list = res.schools ?? [];
        setSchools(list);
        const preferred =
          (activeContext?.schoolId && list.some((s) => s.id === activeContext.schoolId)
            ? activeContext.schoolId
            : list[0]?.id) ?? '';
        setSchoolId(preferred);
      } catch {
        // Ignore; user may still submit if backend resolves default school
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeContext?.schoolId]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchingStudents(true);
      try {
        const params = new URLSearchParams();
        if (studentQuery.trim()) params.set('search', studentQuery.trim());
        params.set('limit', '15');
        const res = await apiFetch<{ items: LinkableStudentOption[] }>(
          `/students/link-search?${params.toString()}`
        );
        if (!cancelled) setStudentResults(res.items ?? []);
      } catch {
        if (!cancelled) setStudentResults([]);
      } finally {
        if (!cancelled) setSearchingStudents(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [studentQuery]);

  const selectedIds = useMemo(
    () => new Set(pendingLinks.map((p) => p.student.id)),
    [pendingLinks]
  );

  const distinctSchoolCount = useMemo(() => {
    const ids = new Set<string>();
    if (schoolId) ids.add(schoolId);
    for (const p of pendingLinks) ids.add(p.student.schoolId);
    return ids.size;
  }, [schoolId, pendingLinks]);

  const addStudentLink = (student: LinkableStudentOption) => {
    if (selectedIds.has(student.id)) return;
    setPendingLinks((prev) => [
      ...prev,
      {
        student,
        relationship: 'GUARDIAN',
        isPrimary: prev.length === 0,
        isEmergencyContact: true,
      },
    ]);
  };

  const removeStudentLink = (studentId: string) => {
    setPendingLinks((prev) => prev.filter((p) => p.student.id !== studentId));
  };

  const updateStudentLink = (
    studentId: string,
    patch: Partial<Pick<PendingStudentLink, 'relationship' | 'isPrimary' | 'isEmergencyContact'>>
  ) => {
    setPendingLinks((prev) =>
      prev.map((p) => (p.student.id === studentId ? { ...p, ...patch } : p))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (fullName.trim().length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }
    if (phone.trim().length < 7) {
      setFormError('Enter a valid phone number.');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Enter a valid email address or leave blank.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ guardian: GuardianDetail }>('/guardians', {
        method: 'POST',
        body: JSON.stringify({
          ...(schoolId ? { schoolId } : {}),
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim().toLowerCase(),
          occupation: occupation.trim() || null,
          studentLinks: pendingLinks.map((p) => ({
            studentId: p.student.id,
            relationship: p.relationship,
            isPrimary: p.isPrimary,
            isEmergencyContact: p.isEmergencyContact,
          })),
        }),
      });
      notify(
        'success',
        `${res.guardian.fullName} added${pendingLinks.length > 0 ? ` with ${pendingLinks.length} linked student${pendingLinks.length === 1 ? '' : 's'}` : ''}.`
      );
      navigate(`/app/guardians/${encodeURIComponent(res.guardian.id)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save parent/guardian.';
      setFormError(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Add Parent / Guardian"
      breadcrumb="Students / Parents & Guardians / Add"
      actions={
        <button
          type="button"
          onClick={() => navigate('/app/guardians')}
          className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to list</span>
        </button>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {formError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
          >
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Parent / Guardian Profile */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-6 py-4 bg-[#1B6E1B] dark:bg-[#143d1d] flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <UserPlus className="w-4.5 h-4.5 text-white" />
              </div>
              <div>
                <h2 className="font-display text-sm font-semibold text-white">
                  Parent / guardian details
                </h2>
                <p className="text-xs text-emerald-100/90">
                  Primary contact information used for alerts and portal access.
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              {schools.length > 1 && (
                <div>
                  <FormFieldLabel htmlFor="guardian-school" label="Primary school" required />
                  <select
                    id="guardian-school"
                    value={schoolId}
                    onChange={(e) => setSchoolId(e.target.value)}
                    required
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                  >
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Students from other schools can still be linked on the right.
                  </p>
                </div>
              )}

              <div>
                <FormFieldLabel htmlFor="guardian-full-name" label="Full name" required />
                <input
                  id="guardian-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Mary Njeri Kamau"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                />
              </div>

              <div>
                <FormFieldLabel htmlFor="guardian-phone" label="Phone number" required />
                <input
                  id="guardian-phone"
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0712 345 678"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                />
              </div>

              <div>
                <FormFieldLabel htmlFor="guardian-email" label="Email address" optional />
                <input
                  id="guardian-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="mary.kamau@example.com"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Used to match this parent across schools and create a portal login later.
                </p>
              </div>

              <div>
                <FormFieldLabel htmlFor="guardian-occupation" label="Occupation" optional />
                <input
                  id="guardian-occupation"
                  type="text"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="Civil Engineer"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                />
              </div>
            </div>
          </div>

          {/* Right column: Cross-School Student Linking */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Link students (optional)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    A parent can be linked to multiple students in the same school or across different schools.
                  </p>
                </div>
              </div>
              {pendingLinks.length > 0 && (
                <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] tabular-nums">
                  {pendingLinks.length} selected
                  {distinctSchoolCount > 1 ? ` · ${distinctSchoolCount} schools` : ''}
                </span>
              )}
            </div>

            <div className="p-6 space-y-5">
              {/* Selected students */}
              {pendingLinks.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Students to link
                  </p>
                  <div className="space-y-2.5">
                    {pendingLinks.map((item) => {
                      const isOtherSchool = schoolId && item.student.schoolId !== schoolId;
                      return (
                        <div
                          key={item.student.id}
                          className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/40 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {item.student.fullName}
                                </p>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.student.admissionNumber}
                                </span>
                                {isOtherSchool && (
                                  <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                    · Other school
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                                <Building2 className="w-3 h-3 shrink-0" />
                                <span>{item.student.schoolName}</span>
                                <span>·</span>
                                <span>
                                  {item.student.gradeLevel}
                                  {item.student.stream ? ` ${item.student.stream}` : ''}
                                </span>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeStudentLink(item.student.id)}
                              aria-label={`Remove ${item.student.fullName}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-4">
                            <select
                              value={item.relationship}
                              onChange={(e) =>
                                updateStudentLink(item.student.id, {
                                  relationship: e.target.value as GuardianRelationship,
                                })
                              }
                              aria-label={`Relationship to ${item.student.fullName}`}
                              className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                            >
                              {RELATIONSHIP_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>

                            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={item.isPrimary}
                                onChange={(e) =>
                                  updateStudentLink(item.student.id, { isPrimary: e.target.checked })
                                }
                                className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                              />
                              <span>Primary guardian</span>
                            </label>

                            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={item.isEmergencyContact}
                                onChange={(e) =>
                                  updateStudentLink(item.student.id, {
                                    isEmergencyContact: e.target.checked,
                                  })
                                }
                                className="rounded border-slate-300 text-[#228B22] focus:ring-[#228B22]"
                              />
                              <span>Emergency contact</span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Search students across authorized schools */}
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentQuery}
                    onChange={(e) => setStudentQuery(e.target.value)}
                    placeholder="Search students across all authorized schools by name, admission #, or grade…"
                    className="w-full h-10 pl-9 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:border-[#228B22] focus:ring-[#228B22]/25"
                  />
                  {searchingStudents && (
                    <Loader2 className="w-4 h-4 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {!searchingStudents && studentQuery && (
                    <button
                      type="button"
                      onClick={() => setStudentQuery('')}
                      aria-label="Clear student search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                  {searchingStudents && studentResults.length === 0 ? (
                    <p className="px-4 py-8 text-xs text-slate-500 dark:text-slate-400 text-center">
                      Searching students…
                    </p>
                  ) : studentResults.length === 0 ? (
                    <div className="px-4 py-8 text-center">
                      <Users className="w-5 h-5 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No students matched your search. You can save now and link students later.
                      </p>
                    </div>
                  ) : (
                    studentResults.map((stu) => {
                      const alreadySelected = selectedIds.has(stu.id);
                      const otherSchool = Boolean(schoolId && stu.schoolId !== schoolId);
                      return (
                        <div
                          key={stu.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {stu.fullName}
                              </span>
                              <span className="font-mono text-[11px] text-slate-400">
                                {stu.admissionNumber}
                              </span>
                              {otherSchool && (
                                <span className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80]">
                                  · Cross-school
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {stu.schoolName} · {stu.gradeLevel}
                              {stu.stream ? ` ${stu.stream}` : ''} · {stu.campusName}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={alreadySelected}
                            onClick={() => addStudentLink(stu)}
                            className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                          >
                            {alreadySelected ? (
                              <span>Added</span>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/app/guardians')}
            disabled={submitting}
            className="h-10 px-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-10 px-5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-60 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitting ? 'Saving…' : 'Save parent / guardian'}</span>
          </button>
        </div>
      </form>
    </AppShell>
  );
}
