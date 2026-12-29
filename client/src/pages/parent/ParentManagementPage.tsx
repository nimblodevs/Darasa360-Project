import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  MailCheck,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  AdminParentLinkItem,
  ParentLanguage,
  ParentLinkStatus,
  ParentRelationship,
} from '@shared/types.ts';
import { AppShell } from '../../components/AppShell.tsx';
import { PageHeader, PAGE_HEADER_PRIMARY_BTN, PAGE_HEADER_SECONDARY_BTN } from '../../components/PageHeader.tsx';
import { InfoCard } from '../../components/InfoCard.tsx';
import { FormModal } from '../../components/FormModal.tsx';
import { FormFieldLabel } from '../../components/FormFieldLabel.tsx';
import { LoadingState } from '../../components/LoadingState.tsx';
import { useToast } from '../../components/ToastProvider.tsx';
import { useAuth } from '../../lib/authContext.tsx';
import { apiFetch } from '../../lib/api.ts';
import {
  adminCreateParentLink,
  adminUpdateParentLink,
  fetchAdminParentLinks,
  getParentBadgeTone,
  runAdminWeeklyDigest,
} from './parentApi.ts';

interface StudentOption {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  admissionNumber: string;
  gradeLevel: string;
  campusId: string;
}

const INPUT_CLASS =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]';

export function ParentManagementPage() {
  const { activeContext, activeRoleKey, user } = useAuth();
  const { notify } = useToast();

  const schoolId = activeContext?.schoolId ?? null;
  const isSchoolAdmin =
    Boolean(user?.isPlatformAdmin) ||
    activeRoleKey === 'school_admin' ||
    activeRoleKey === 'organization_admin' ||
    Boolean(activeContext?.roleKeys?.includes('school_admin'));

  const [loading, setLoading] = useState(true);
  const [links, setLinks] = useState<AdminParentLinkItem[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | ParentLinkStatus>('all');
  const [search, setSearch] = useState('');

  // Link parent modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [preferredLang, setPreferredLang] = useState<ParentLanguage>('en');
  const [relationship, setRelationship] = useState<ParentRelationship>('mother');
  const [isPrimaryContact, setIsPrimaryContact] = useState(true);
  const [canViewAcademics, setCanViewAcademics] = useState(true);
  const [canViewFinance, setCanViewFinance] = useState(true);
  const [isAuthorizedPickup, setIsAuthorizedPickup] = useState(true);
  const [linkBusy, setLinkBusy] = useState(false);

  // Edit link permissions modal
  const [editTarget, setEditTarget] = useState<AdminParentLinkItem | null>(null);
  const [editRel, setEditRel] = useState<ParentRelationship>('guardian');
  const [editPrimary, setEditPrimary] = useState(false);
  const [editAcademics, setEditAcademics] = useState(true);
  const [editFinance, setEditFinance] = useState(true);
  const [editPickup, setEditPickup] = useState(true);
  const [editStatus, setEditStatus] = useState<ParentLinkStatus>('active');
  const [editBusy, setEditBusy] = useState(false);

  // Weekly digest modal
  const [digestModalOpen, setDigestModalOpen] = useState(false);
  const [forceIgnoreQuietHours, setForceIgnoreQuietHours] = useState(false);
  const [digestBusy, setDigestBusy] = useState(false);
  const [digestSummary, setDigestSummary] = useState<{
    processedCount: number;
    sentCount: number;
    deferredCount: number;
    skippedCount: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [linksRes, studentsRes] = await Promise.all([
        fetchAdminParentLinks({
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
        }),
        schoolId
          ? apiFetch<{ items: StudentOption[] }>(`/schools/${schoolId}/students?limit=200&offset=0`).catch(
              () => ({ items: [] })
            )
          : Promise.resolve({ items: [] }),
      ]);
      setLinks(linksRes.links);
      setStudents(studentsRes.items);
      if (studentsRes.items[0]) {
        setStudentId((prev) => prev || studentsRes.items[0].id);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load parent links.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, schoolId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const counts = useMemo(() => {
    const active = links.filter((l) => l.status === 'active').length;
    const pending = links.filter((l) => l.status === 'pending_verification').length;
    const restricted = links.filter((l) => !l.canViewFinance || !l.canViewAcademics).length;
    return { total: links.length, active, pending, restricted };
  }, [links]);

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkBusy(true);
    try {
      const res = await adminCreateParentLink({
        studentId,
        phone: phone.trim(),
        fullName: fullName.trim(),
        email: email.trim() || null,
        nationalId: nationalId.trim() || null,
        preferredLanguage: preferredLang,
        relationship,
        isPrimaryContact,
        canViewAcademics,
        canViewFinance,
        isAuthorizedPickup,
        status: 'active',
      });
      notify(
        'success',
        res.reusedExistingAccount
          ? 'Linked student to existing guardian phone account (multi-sibling login shared).'
          : 'New guardian profile & parent link created.'
      );
      setLinkModalOpen(false);
      setPhone('');
      setFullName('');
      setEmail('');
      setNationalId('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create parent link.');
    } finally {
      setLinkBusy(false);
    }
  };

  const openEdit = (item: AdminParentLinkItem) => {
    setEditTarget(item);
    setEditRel(item.relationship);
    setEditPrimary(item.isPrimaryContact);
    setEditAcademics(item.canViewAcademics);
    setEditFinance(item.canViewFinance);
    setEditPickup(item.isAuthorizedPickup);
    setEditStatus(item.status);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditBusy(true);
    try {
      await adminUpdateParentLink(editTarget.id, {
        relationship: editRel,
        isPrimaryContact: editPrimary,
        canViewAcademics: editAcademics,
        canViewFinance: editFinance,
        isAuthorizedPickup: editPickup,
        status: editStatus,
      });
      notify('success', `Updated guardian permissions for ${editTarget.parentName}.`);
      setEditTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update parent link.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleQuickApprove = async (item: AdminParentLinkItem, nextStatus: 'active' | 'revoked') => {
    try {
      await adminUpdateParentLink(item.id, { status: nextStatus });
      notify(
        'success',
        nextStatus === 'active'
          ? `Approved guardian claim for ${item.studentName}.`
          : `Revoked guardian link for ${item.studentName}.`
      );
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleRunDigest = async (e: React.FormEvent) => {
    e.preventDefault();
    setDigestBusy(true);
    try {
      const res = await runAdminWeeklyDigest(forceIgnoreQuietHours);
      setDigestSummary(res);
      notify(
        'success',
        `Weekly digest processed: ${res.sentCount} sent, ${res.deferredCount} deferred for quiet hours.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to run weekly digest.');
    } finally {
      setDigestBusy(false);
    }
  };

  return (
    <AppShell title="Parent Portal Links">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Family Access Governance"
          title="Parent Portal Links & Permissions"
          subtitle="Sibling-aware guardian linking (auto-reuses Kenyan 254 phone accounts), claim approvals, and granular permissions."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {isSchoolAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setDigestSummary(null);
                    setDigestModalOpen(true);
                  }}
                  className={PAGE_HEADER_SECONDARY_BTN}
                >
                  <MailCheck className="w-4 h-4" />
                  <span>Run Weekly Digest</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setLinkModalOpen(true)}
                className={PAGE_HEADER_PRIMARY_BTN}
              >
                <Plus className="w-4 h-4" />
                <span>Link Parent to Student</span>
              </button>
            </div>
          }
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <InfoCard label="Total Links" value={counts.total} icon={Users} />
          <InfoCard
            label="Active Links"
            value={counts.active}
            tone="positive"
            icon={UserCheck}
          />
          <InfoCard
            label="Pending Claims"
            value={counts.pending}
            tone={counts.pending > 0 ? 'warning' : 'default'}
            icon={ShieldAlert}
          />
          <InfoCard
            label="Scoped / Restricted"
            value={counts.restricted}
            hint="Finance or Academics disabled"
            icon={CheckCircle2}
          />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: 'All Links' },
                { id: 'pending_verification', label: 'Pending Claims' },
                { id: 'active', label: 'Active' },
                { id: 'revoked', label: 'Revoked' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  statusFilter === f.id
                    ? 'bg-[#228B22] border-[#228B22] text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search parent, student, adm no..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-64"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50"
              title="Refresh"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading guardian links..." />
        ) : links.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
            No parent-student links match the current filters.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                    <th className="py-3 px-4">Parent / Guardian</th>
                    <th className="py-3 px-4">Student & Campus</th>
                    <th className="py-3 px-4">Permissions</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {links.map((item) => (
                    <tr key={item.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.parentName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {item.parentPhone ?? 'No phone'} · {item.preferredLanguage.toUpperCase()}
                        </div>
                        {item.parentEmail && (
                          <div className="text-[11px] text-slate-400">{item.parentEmail}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.studentName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {item.admissionNumber} · {item.gradeLevel} · {item.campusName}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {item.relationship}
                          {item.isPrimaryContact ? ' · Primary Contact' : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              item.canViewAcademics
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                            }`}
                          >
                            Academics: {item.canViewAcademics ? 'Yes' : 'No'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              item.canViewFinance
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                            }`}
                          >
                            Finance: {item.canViewFinance ? 'Yes' : 'No'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              item.isAuthorizedPickup
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            Pickup: {item.isAuthorizedPickup ? 'Yes' : 'No'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded border text-[11px] font-semibold capitalize ${getParentBadgeTone(
                            item.status
                          )}`}
                        >
                          {item.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {item.status === 'pending_verification' && (
                          <button
                            type="button"
                            onClick={() => void handleQuickApprove(item, 'active')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#228B22] hover:bg-[#1B6E1B] text-white font-semibold"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        {item.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => void handleQuickApprove(item, 'revoked')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create Link Modal */}
      <FormModal
        open={linkModalOpen}
        title="Link Parent / Guardian to Student"
        subtitle="Existing Kenyan phone numbers in this school automatically share one login across siblings."
        busy={linkBusy}
        onClose={() => setLinkModalOpen(false)}
      >
        <form onSubmit={handleCreateLink} className="space-y-4">
          <div>
            <FormFieldLabel htmlFor="lnk-stu" label="Student" required />
            <select
              id="lnk-stu"
              required
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className={INPUT_CLASS}
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {[s.firstName, s.lastName].filter(Boolean).join(' ') || s.fullName} ({s.admissionNumber} · {s.gradeLevel})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="lnk-phone" label="Kenyan Phone (07... / 254...)" required />
              <input
                id="lnk-phone"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0722 123 456"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="lnk-name" label="Guardian Full Name" required />
              <input
                id="lnk-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Peter Kariuki"
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="lnk-email" label="Email Address" optional />
              <input
                id="lnk-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guardian@example.co.ke"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <FormFieldLabel htmlFor="lnk-nid" label="National ID (Encrypted)" optional />
              <input
                id="lnk-nid"
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value)}
                placeholder="27491022"
                className={INPUT_CLASS}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="lnk-rel" label="Relationship" required />
              <select
                id="lnk-rel"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value as ParentRelationship)}
                className={INPUT_CLASS}
              >
                <option value="mother">Mother</option>
                <option value="father">Father</option>
                <option value="guardian">Guardian</option>
                <option value="sponsor">Sponsor</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="lnk-lang" label="Preferred Language" required />
              <select
                id="lnk-lang"
                value={preferredLang}
                onChange={(e) => setPreferredLang(e.target.value as ParentLanguage)}
                className={INPUT_CLASS}
              >
                <option value="en">English (EN)</option>
                <option value="sw">Kiswahili (SW)</option>
              </select>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
            <label className="flex items-center justify-between">
              <span>Primary Contact</span>
              <input type="checkbox" checked={isPrimaryContact} onChange={(e) => setIsPrimaryContact(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Can View Academics (Assignments, CBC, Report Cards)</span>
              <input type="checkbox" checked={canViewAcademics} onChange={(e) => setCanViewAcademics(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Can View Finance (Balances, Invoices, M-Pesa STK)</span>
              <input type="checkbox" checked={canViewFinance} onChange={(e) => setCanViewFinance(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Authorized Gate Pickup & Delegation</span>
              <input type="checkbox" checked={isAuthorizedPickup} onChange={(e) => setIsAuthorizedPickup(e.target.checked)} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLinkModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={linkBusy || !studentId}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {linkBusy ? 'Linking…' : 'Create / Reuse Guardian Link'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Edit Link Permissions Modal */}
      <FormModal
        open={Boolean(editTarget)}
        title={editTarget ? `Edit Permissions · ${editTarget.parentName}` : 'Edit Link'}
        subtitle={editTarget ? `${editTarget.studentName} (${editTarget.admissionNumber})` : undefined}
        busy={editBusy}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FormFieldLabel htmlFor="ed-rel" label="Relationship" required />
              <select
                id="ed-rel"
                value={editRel}
                onChange={(e) => setEditRel(e.target.value as ParentRelationship)}
                className={INPUT_CLASS}
              >
                <option value="mother">Mother</option>
                <option value="father">Father</option>
                <option value="guardian">Guardian</option>
                <option value="sponsor">Sponsor</option>
              </select>
            </div>
            <div>
              <FormFieldLabel htmlFor="ed-status" label="Link Status" required />
              <select
                id="ed-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as ParentLinkStatus)}
                className={INPUT_CLASS}
              >
                <option value="active">Active</option>
                <option value="pending_verification">Pending Verification</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
            <label className="flex items-center justify-between">
              <span>Primary Contact</span>
              <input type="checkbox" checked={editPrimary} onChange={(e) => setEditPrimary(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Can View Academics</span>
              <input type="checkbox" checked={editAcademics} onChange={(e) => setEditAcademics(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Can View Finance</span>
              <input type="checkbox" checked={editFinance} onChange={(e) => setEditFinance(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between">
              <span>Authorized Gate Pickup</span>
              <input type="checkbox" checked={editPickup} onChange={(e) => setEditPickup(e.target.checked)} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={editBusy}
              className="px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              {editBusy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Weekly Digest Modal */}
      <FormModal
        open={digestModalOpen}
        title="Run Bilingual Weekly Family Digest"
        subtitle="Generates consolidated EN / SW summaries across all active linked families, honoring EAT quiet hours (20:00–06:30)."
        busy={digestBusy}
        onClose={() => setDigestModalOpen(false)}
      >
        <form onSubmit={handleRunDigest} className="space-y-4">
          <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
            <span>Override Quiet Hours Window (Send immediately instead of deferring to 06:30 EAT)</span>
            <input
              type="checkbox"
              checked={forceIgnoreQuietHours}
              onChange={(e) => setForceIgnoreQuietHours(e.target.checked)}
            />
          </label>
          {digestSummary && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 text-xs space-y-1">
              <div className="font-semibold text-emerald-800 dark:text-emerald-200">
                Digest Run Complete
              </div>
              <div>Processed Families: {digestSummary.processedCount}</div>
              <div>Sent Now: {digestSummary.sentCount}</div>
              <div>Deferred (Quiet Hours): {digestSummary.deferredCount}</div>
              <div>Skipped: {digestSummary.skippedCount}</div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDigestModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={digestBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{digestBusy ? 'Running…' : 'Dispatch Weekly Digest'}</span>
            </button>
          </div>
        </form>
      </FormModal>
    </AppShell>
  );
}
