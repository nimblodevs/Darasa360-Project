import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Phone, Search, ShieldCheck, UserCheck } from 'lucide-react';
import { AppShell } from '../../components/AppShell.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { useAuth } from '../../lib/authContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import { fetchGateStudentPickups } from './parentApi.ts';

interface StudentCandidate {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  admissionNumber: string;
  gradeLevel: string;
  campusName?: string;
}

export function GatePickupVerifyPage() {
  const { activeContext } = useAuth();
  const { notify } = useToast();

  const schoolId = activeContext?.schoolId ?? null;
  const [students, setStudents] = useState<StudentCandidate[]>([]);
  const [search, setSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingVerify, setLoadingVerify] = useState(false);
  const [pickupData, setPickupData] = useState<Awaited<ReturnType<typeof fetchGateStudentPickups>> | null>(
    null
  );

  useEffect(() => {
    if (!schoolId) {
      setLoadingStudents(false);
      return;
    }
    let cancelled = false;
    setLoadingStudents(true);
    apiFetch<{ items: StudentCandidate[] }>(`/schools/${schoolId}/students?limit=200&offset=0`)
      .then((res) => {
        if (cancelled) return;
        setStudents(res.items);
        if (res.items[0]) {
          setSelectedStudentId((prev) => prev || res.items[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) notify('error', err instanceof Error ? err.message : 'Unable to load students.');
      })
      .finally(() => {
        if (!cancelled) setLoadingStudents(false);
      });
    return () => {
      cancelled = true;
    };
  }, [schoolId, notify]);

  const loadPickups = useCallback(
    async (stuId: string) => {
      if (!stuId) return;
      setLoadingVerify(true);
      try {
        const res = await fetchGateStudentPickups(stuId);
        setPickupData(res);
      } catch (err) {
        setPickupData(null);
        notify('error', err instanceof Error ? err.message : 'Unable to verify gate pickups.');
      } finally {
        setLoadingVerify(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    if (selectedStudentId) {
      void loadPickups(selectedStudentId);
    }
  }, [selectedStudentId, loadPickups]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => {
      const name = ([s.firstName, s.lastName].filter(Boolean).join(' ') || s.fullName || '').toLowerCase();
      return name.includes(q) || s.admissionNumber.toLowerCase().includes(q);
    });
  }, [students, search]);

  return (
    <AppShell title="Gate Pickup Verification">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Campus Gate Security"
          title="Gate Pickup Authorization Desk"
          subtitle="Verify active guardians and non-expired delegated pickup contacts before releasing a student."
        />

        {loadingStudents ? (
          <LoadingState label="Loading campus roster..." />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Student Picker */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student or Adm No..."
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>

              <div className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
                {filteredStudents.map((stu) => {
                  const active = stu.id === selectedStudentId;
                  const label = [stu.firstName, stu.lastName].filter(Boolean).join(' ') || stu.fullName;
                  return (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => setSelectedStudentId(stu.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors ${
                        active
                          ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80]'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-xs font-semibold">{label}</div>
                      <div className="text-[11px] font-mono opacity-80">
                        {stu.admissionNumber} · {stu.gradeLevel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Verification Panel */}
            <div className="lg:col-span-2 space-y-5">
              {loadingVerify ? (
                <LoadingState label="Verifying active pickup authorizations..." />
              ) : !pickupData ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
                  Select a student on the left to inspect authorized pickups.
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        Verified Student Profile
                      </div>
                      <h2 className="text-lg font-display font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {pickupData.student.fullName}
                      </h2>
                      <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        {pickupData.student.admissionNumber} · {pickupData.student.gradeLevel} ·{' '}
                        {pickupData.student.campusName}
                      </p>
                    </div>
                    <ShieldCheck className="w-8 h-8 text-[#228B22]" />
                  </div>

                  {/* Authorized Guardians */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h3 className="text-sm font-display font-semibold flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-[#228B22]" />
                      <span>Authorized Parents & Guardians ({pickupData.authorizedGuardians.length})</span>
                    </h3>
                    {pickupData.authorizedGuardians.length === 0 ? (
                      <p className="text-xs text-slate-500">No linked guardians with pickup permission.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {pickupData.authorizedGuardians.map((g) => (
                          <div
                            key={g.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm">{g.fullName}</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 capitalize">
                                {g.relationship}
                              </span>
                            </div>
                            {g.phone && (
                              <div className="flex items-center gap-1.5 font-mono text-slate-600 dark:text-slate-300">
                                <Phone className="w-3 h-3" /> {g.phone}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Delegated Active Pickups */}
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h3 className="text-sm font-display font-semibold">
                      Active Delegated Gate Pickups ({pickupData.delegatedPickups.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Only active, non-expired delegates appear here. Deactivated contacts are automatically excluded.
                    </p>
                    {pickupData.delegatedPickups.length === 0 ? (
                      <p className="text-xs text-slate-500 py-3">
                        No active delegated pickup persons registered for this student.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {pickupData.delegatedPickups.map((p) => (
                          <div
                            key={p.id}
                            className="rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20 p-3.5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm">{p.fullName}</span>
                              <span className="px-2 py-0.5 rounded bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                                {p.relationship}
                              </span>
                            </div>
                            <div className="font-mono text-slate-700 dark:text-slate-200">
                              {p.phone}
                              {p.nationalIdLast4 ? ` · National ID ••••${p.nationalIdLast4}` : ''}
                            </div>
                            {p.validUntil && (
                              <div className="text-[11px] text-slate-500">
                                Valid until {p.validUntil.slice(0, 10)}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
