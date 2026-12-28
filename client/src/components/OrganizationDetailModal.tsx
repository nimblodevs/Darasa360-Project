import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import type {
  OrganizationSchoolStructure,
  OrganizationRecord,
} from '@shared/types.ts';
import { KENYA_COUNTIES, getSubCountiesForCounty } from '@shared/kenyaLocations.ts';
import { apiFetch } from '../lib/api.ts';
import { normalizePhoneForComparison } from '../lib/schoolFormUtils.ts';
import {
  useContactOtpVerification,
  useContactVerificationPolicy,
} from '../lib/useContactVerification.ts';
import { DocumentPreviewModal, type DocumentPreviewItem } from './DocumentPreviewModal.tsx';
import { EntityDocumentsSection, type EntityDocumentTypeOption } from './EntityDocumentsSection.tsx';
import { FormFieldLabel } from './FormFieldLabel.tsx';
import { EntityLogoHeaderBadge, LogoUploadAvatar } from './LogoUploadAvatar.tsx';
import { useToast } from './ToastProvider.tsx';
import { VerifiedBadgeIcon } from './VerifiedBadgeIcon.tsx';
import { VerifiedContactField } from './VerifiedContactField.tsx';

const ORG_DOC_TYPE_OPTIONS: EntityDocumentTypeOption[] = [
  { value: 'CERTIFICATE_OF_INCORPORATION', label: 'Certificate of Incorporation / Entity Registration' },
  { value: 'TAX_COMPLIANCE', label: 'KRA PIN / Tax Compliance Certificate' },
  { value: 'DIRECTOR_ID_COPY', label: 'Director / Authorized Representative ID Copy' },
  { value: 'CR12_OR_LIST', label: 'CR12 / List of Directors' },
  { value: 'OTHER', label: 'Other supporting document' },
];

export type OrganizationDetailRecord = OrganizationRecord & {
  schoolStructure: OrganizationSchoolStructure;
  schoolCount: number;
  campusCount: number;
  canEdit?: boolean;
};

function formatDate(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

interface OrganizationDetailModalProps {
  organization: OrganizationDetailRecord | null;
  initialMode?: 'view' | 'edit';
  canEdit?: boolean;
  isPlatformAdmin?: boolean;
  onClose: () => void;
  onUpdated: (updated: OrganizationRecord) => Promise<void> | void;
  suppressEscape?: boolean;
}

export function OrganizationDetailModal({
  organization,
  initialMode = 'view',
  canEdit = false,
  isPlatformAdmin = false,
  onClose,
  onUpdated,
  suppressEscape = false,
}: OrganizationDetailModalProps) {
  const { notify } = useToast();
  const verificationPolicy = useContactVerificationPolicy();
  const copyTimerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'view' | 'edit'>(initialMode);
  const [name, setName] = useState('');
  const [schoolStructure, setSchoolStructure] = useState<OrganizationSchoolStructure>('MULTIPLE');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [motto, setMotto] = useState('');
  const [vision, setVision] = useState('');
  const [mission, setMission] = useState('');
  const [county, setCounty] = useState('');
  const [subCounty, setSubCounty] = useState('');
  const [poAddress, setPoAddress] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedField, setCopiedField] = useState<'slug' | 'phone' | 'email' | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentPreviewItem | null>(null);

  const orgEmailOtp = useContactOtpVerification({
    kind: 'email',
    value: email,
    contextLabel: name || organization?.name,
    availabilityField: 'orgEmail',
    checkUnique: true,
    excludeOrganizationId: organization?.id,
    enabled: Boolean(organization) && mode === 'edit',
    onNotify: notify,
  });

  const orgPhoneOtp = useContactOtpVerification({
    kind: 'phone',
    value: phoneNumber,
    contextLabel: name || organization?.name,
    availabilityField: 'orgPhone',
    checkUnique: true,
    excludeOrganizationId: organization?.id,
    enabled: Boolean(organization) && mode === 'edit',
    onNotify: notify,
  });

  const hydrateForm = (target: OrganizationDetailRecord) => {
    setName(target.name ?? '');
    setSchoolStructure(target.schoolStructure ?? 'MULTIPLE');
    setLogoUrl(target.logoUrl ?? null);
    setMotto(target.motto ?? '');
    setVision(target.vision ?? '');
    setMission(target.mission ?? '');
    setCounty(target.county ?? '');
    setSubCounty(target.subCounty ?? '');
    setPoAddress(target.poAddress ?? '');
    setPhoneNumber(target.phoneNumber ?? '');
    setEmail(target.email ?? '');
    orgEmailOtp.reset();
    orgPhoneOtp.reset();
  };

  useEffect(() => {
    if (!organization) return;
    setMode(canEdit ? initialMode : 'view');
    hydrateForm(organization);
    setCopiedField(null);
    setPreviewDoc(null);
  }, [organization, initialMode, canEdit]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!organization || suppressEscape || previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        if (mode === 'edit' && initialMode === 'view') {
          hydrateForm(organization);
          setMode('view');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [organization, suppressEscape, previewDoc, mode, initialMode, saving, onClose]);

  if (!organization) return null;

  const emailUnchangedAndVerified =
    Boolean(organization.emailVerifiedAt) &&
    Boolean(email.trim()) &&
    email.trim().toLowerCase() === (organization.email ?? '').trim().toLowerCase();
  const phoneUnchangedAndVerified =
    Boolean(organization.phoneVerifiedAt) &&
    Boolean(phoneNumber.trim()) &&
    normalizePhoneForComparison(phoneNumber) ===
      normalizePhoneForComparison(organization.phoneNumber ?? '');

  const isEmailVerifiedNow = emailUnchangedAndVerified || orgEmailOtp.verified;
  const isPhoneVerifiedNow = phoneUnchangedAndVerified || orgPhoneOtp.verified;

  const statusLabel =
    organization.status === 'ACTIVE'
      ? 'Active'
      : organization.status === 'SUSPENDED'
        ? 'Suspended'
        : 'Inactive';
  const statusToneClass =
    organization.status === 'ACTIVE'
      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
      : organization.status === 'SUSPENDED'
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-slate-500 dark:text-slate-400';

  const canChangeStructure =
    isPlatformAdmin &&
    (organization.schoolStructure === 'SINGLE' || organization.schoolCount <= 1);

  const handleCopy = async (field: 'slug' | 'phone' | 'email', value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      notify('error', `Unable to copy ${label}.`);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      notify('error', 'Organization name must be at least 2 characters.');
      return;
    }

    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      notify('error', 'Enter a valid organization email address.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: trimmedName,
        logoUrl: logoUrl ?? null,
        motto: motto.trim() || null,
        vision: vision.trim() || null,
        mission: mission.trim() || null,
        county: county.trim() || null,
        subCounty: subCounty.trim() || null,
        poAddress: poAddress.trim() || null,
        phoneNumber: phoneNumber.trim() || null,
        email: trimmedEmail ? trimmedEmail.toLowerCase() : null,
        ...(orgEmailOtp.verificationToken
          ? { emailVerificationToken: orgEmailOtp.verificationToken }
          : {}),
        ...(orgPhoneOtp.verificationToken
          ? { phoneVerificationToken: orgPhoneOtp.verificationToken }
          : {}),
      };
      if (isPlatformAdmin && schoolStructure !== organization.schoolStructure) {
        payload.schoolStructure = schoolStructure;
      }
      const res = await apiFetch<{ organization: OrganizationRecord }>(`/organizations/${organization.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onUpdated(res.organization);
      notify('success', `Organization "${res.organization.name}" updated.`);
      setMode('view');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update organization.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="org-detail-modal-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 sm:px-7 py-5 bg-[#1B6E1B] dark:bg-[#143d1d] border-b border-[#165916] dark:border-[#1e5229] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <EntityLogoHeaderBadge
              logoUrl={organization.logoUrl}
              name={organization.name}
              code={organization.code ?? undefined}
              defaultInitials="OR"
            />
            <div className="min-w-0">
              <h2
                id="org-detail-modal-title"
                className="font-display text-lg sm:text-xl font-bold tracking-tight text-white truncate"
              >
                {mode === 'edit' ? 'Edit organization' : organization.name}
              </h2>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-emerald-100/90">
                <span className="font-mono text-white font-medium">/{organization.slug}</span>
                <span aria-hidden="true" className="text-emerald-200/70">·</span>
                <span>
                  {organization.schoolStructure === 'MULTIPLE'
                    ? 'Multiple schools allowed'
                    : 'Single-school organization'}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            disabled={saving}
            onClick={onClose}
            className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'view' ? (
          <>
            {/* At-a-glance Summary Strip */}
            <dl className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
              <div className="px-5 sm:px-6 py-3.5 border-r border-b sm:border-b-0 border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Status
                </dt>
                <dd className={`mt-1 text-sm font-semibold ${statusToneClass}`}>
                  {statusLabel}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5 sm:border-r border-b sm:border-b-0 border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Structure
                </dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {organization.schoolStructure === 'MULTIPLE' ? 'Multi-school' : 'One school'}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5 border-r border-slate-200/70 dark:border-slate-800">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Schools
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {organization.schoolCount}
                </dd>
              </div>
              <div className="px-5 sm:px-6 py-3.5">
                <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Branches
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {organization.campusCount}
                </dd>
              </div>
            </dl>

            {/* Primary Details */}
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-0 md:divide-x md:divide-slate-100 md:dark:divide-slate-800">
                {/* Left Column: Identity */}
                <section className="md:pr-8 space-y-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Identity &amp; workspace
                  </h3>

                  <dl className="space-y-4">
                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Organization name
                      </dt>
                      <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                        {organization.name}
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Workspace identifier
                      </dt>
                      <dd className="mt-1 flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
                          darasa360.app/{organization.slug}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy('slug', organization.slug, 'workspace identifier')}
                          aria-label={copiedField === 'slug' ? 'Identifier copied' : 'Copy workspace identifier'}
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0"
                        >
                          {copiedField === 'slug' ? (
                            <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </dd>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Motto
                      </dt>
                      <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                        {organization.motto ? (
                          <span className="italic">&ldquo;{organization.motto}&rdquo;</span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* Right Column: Statements */}
                <section className="pt-7 border-t border-slate-100 dark:border-slate-800 md:pt-0 md:border-t-0 md:pl-8 space-y-5">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Vision &amp; mission
                  </h3>

                  <dl className="space-y-4">
                    <div>
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Vision
                      </dt>
                      <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                        {organization.vision || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Mission
                      </dt>
                      <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                        {organization.mission || (
                          <span className="text-slate-400 dark:text-slate-500">Not set</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>

              {/* Location & Contact */}
              <section className="mt-6 pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Location &amp; contact
                </h3>

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      County &amp; sub-county
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                      {organization.county || organization.subCounty ? (
                        [organization.subCounty, organization.county].filter(Boolean).join(', ')
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Address
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                      {organization.poAddress || (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Phone number
                    </dt>
                    <dd className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-800 dark:text-slate-200">
                      {organization.phoneNumber ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs tabular-nums truncate">
                              {organization.phoneNumber}
                            </span>
                            {organization.phoneVerifiedAt && (
                              <VerifiedBadgeIcon
                                label="Verified phone number"
                                verifiedAt={organization.phoneVerifiedAt}
                                className="w-4 h-4"
                              />
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy('phone', organization.phoneNumber!, 'phone number')}
                            aria-label={copiedField === 'phone' ? 'Phone copied' : 'Copy phone number'}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0"
                          >
                            {copiedField === 'phone' ? (
                              <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Email address
                    </dt>
                    <dd className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-800 dark:text-slate-200">
                      {organization.email ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{organization.email}</span>
                            {organization.emailVerifiedAt && (
                              <VerifiedBadgeIcon
                                label="Verified email address"
                                verifiedAt={organization.emailVerifiedAt}
                                className="w-4 h-4"
                              />
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy('email', organization.email!, 'email address')}
                            aria-label={copiedField === 'email' ? 'Email copied' : 'Copy email address'}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] shrink-0"
                          >
                            {copiedField === 'email' ? (
                              <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Not set</span>
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Documents */}
              <EntityDocumentsSection
                title="Organization documents"
                emptyDescription="No organization documents uploaded yet."
                documents={organization.documents ?? []}
                typeOptions={ORG_DOC_TYPE_OPTIONS}
                canManage={canEdit}
                onPreview={setPreviewDoc}
                onUpload={async (payload) => {
                  const res = await apiFetch<{ organization: OrganizationRecord }>(
                    `/organizations/${organization.id}/documents`,
                    { method: 'POST', body: JSON.stringify(payload) }
                  );
                  await onUpdated(res.organization);
                }}
                onDelete={async (documentId) => {
                  const res = await apiFetch<{ organization: OrganizationRecord }>(
                    `/organizations/${organization.id}/documents/${encodeURIComponent(documentId)}`,
                    { method: 'DELETE' }
                  );
                  await onUpdated(res.organization);
                }}
              />

              {/* Quiet Record Line */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Created{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatDate(organization.createdAt)}
                  </span>
                </span>
                <span>
                  Last updated{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatDate(organization.updatedAt)}
                  </span>
                </span>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-6 sm:px-7 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-end gap-3 shrink-0">
              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                >
                  Close
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      hydrateForm(organization);
                      setMode('edit');
                    }}
                    className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit organization</span>
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-200/80 dark:lg:divide-slate-800">
                {/* Left Column: Identity & Statements */}
                <div className="lg:col-span-6 lg:pr-7 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Identity &amp; statements
                  </h3>

                  <div className="flex flex-col sm:flex-row gap-4 items-start">
                    <LogoUploadAvatar
                      logoUrl={logoUrl}
                      name={name || organization.name}
                      code={organization.code ?? undefined}
                      defaultInitials="OR"
                      label="Organization logo"
                      helperText="PNG, JPG, WebP (max 2 MB)"
                      disabled={saving}
                      sizeClass="w-20 h-20"
                      textClass="text-xl"
                      onChange={setLogoUrl}
                    />

                    <div className="flex-1 min-w-0 w-full space-y-3">
                      <div>
                        <FormFieldLabel
                          htmlFor="edit-org-name"
                          label="Organization name"
                          required
                          meta={`${name.length}/120`}
                        />
                        <input
                          id="edit-org-name"
                          type="text"
                          required
                          aria-required="true"
                          autoFocus
                          maxLength={120}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="edit-org-slug"
                            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                          >
                            Identifier (slug)
                          </label>
                          <input
                            id="edit-org-slug"
                            type="text"
                            readOnly
                            value={`/${organization.slug}`}
                            className="w-full h-9.5 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono text-slate-500 dark:text-slate-400 focus:outline-none cursor-default"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit-org-structure"
                            className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                          >
                            School structure
                          </label>
                          <select
                            id="edit-org-structure"
                            disabled={!canChangeStructure}
                            value={schoolStructure}
                            onChange={(e) =>
                              setSchoolStructure(e.target.value as OrganizationSchoolStructure)
                            }
                            className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                          >
                            <option value="SINGLE">One school</option>
                            <option value="MULTIPLE">Multiple schools</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label
                        htmlFor="edit-org-motto"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Motto
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {motto.length}/160
                      </span>
                    </div>
                    <input
                      id="edit-org-motto"
                      type="text"
                      maxLength={160}
                      value={motto}
                      onChange={(e) => setMotto(e.target.value)}
                      placeholder="e.g. Excellence, Integrity & Service"
                      className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="edit-org-vision"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Vision
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {vision.length}/500
                        </span>
                      </div>
                      <textarea
                        id="edit-org-vision"
                        rows={3}
                        maxLength={500}
                        value={vision}
                        onChange={(e) => setVision(e.target.value)}
                        placeholder="The future your organization aspires to shape for learners."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="edit-org-mission"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Mission
                        </label>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {mission.length}/500
                        </span>
                      </div>
                      <textarea
                        id="edit-org-mission"
                        rows={3}
                        maxLength={500}
                        value={mission}
                        onChange={(e) => setMission(e.target.value)}
                        placeholder="How your schools deliver quality education every day."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 resize-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                      />
                    </div>
                  </div>
                </div>

                {/* Right Column: Location & Contact */}
                <div className="lg:col-span-6 lg:pl-7 pt-5 border-t border-slate-100 dark:border-slate-800 lg:pt-0 lg:border-t-0 space-y-4">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Location &amp; contact
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="edit-org-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        County
                      </label>
                      <div className="relative">
                        <select
                          id="edit-org-county"
                          value={county}
                          onChange={(e) => {
                            const nextCounty = e.target.value;
                            setCounty(nextCounty);
                            const validSubs = getSubCountiesForCounty(nextCounty);
                            if (!validSubs.includes(subCounty)) {
                              setSubCounty('');
                            }
                          }}
                          className="w-full h-9.5 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                        >
                          <option value="">Select county</option>
                          {KENYA_COUNTIES.map((c) => (
                            <option key={c.code} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-org-sub-county"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Sub-county
                      </label>
                      <div className="relative">
                        <select
                          id="edit-org-sub-county"
                          value={subCounty}
                          disabled={!county}
                          onChange={(e) => setSubCounty(e.target.value)}
                          className="w-full h-9.5 pl-3 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 appearance-none focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] disabled:bg-slate-100/80 dark:disabled:bg-slate-900/60 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
                        >
                          <option value="">
                            {county ? 'Select sub-county' : 'Select a county first'}
                          </option>
                          {getSubCountiesForCounty(county).map((sub) => (
                            <option key={sub} value={sub}>
                              {sub}
                            </option>
                          ))}
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-org-address"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Address
                    </label>
                    <input
                      id="edit-org-address"
                      type="text"
                      maxLength={160}
                      value={poAddress}
                      onChange={(e) => setPoAddress(e.target.value)}
                      placeholder="e.g. P.O. Box 12345-00100, Nairobi"
                      className="w-full h-9.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]"
                    />
                  </div>

                  <VerifiedContactField
                    id="edit-org-phone"
                    label="Phone number"
                    type="tel"
                    value={phoneNumber}
                    placeholder="+254 712 345 678"
                    maxLength={40}
                    required={false}
                    showVerify={verificationPolicy.requirePhone && Boolean(phoneNumber.trim())}
                    canVerify={orgPhoneOtp.canVerify}
                    verified={isPhoneVerifiedNow}
                    checking={orgPhoneOtp.checking}
                    availabilityError={orgPhoneOtp.availabilityError}
                    otpSent={orgPhoneOtp.otpSent}
                    otp={orgPhoneOtp.otp}
                    otpSending={orgPhoneOtp.otpSending}
                    otpVerifying={orgPhoneOtp.otpVerifying}
                    otpError={orgPhoneOtp.otpError}
                    otpPreview={orgPhoneOtp.otpPreview}
                    previewHint="Phone verification code (preview):"
                    cooldownRemaining={orgPhoneOtp.cooldownRemaining}
                    disabled={saving}
                    inputClassName="font-mono tabular-nums"
                    otpAriaLabel="Organization phone verification code"
                    verifiedLabel="Organization phone number verified"
                    onChange={(val) => {
                      orgPhoneOtp.handleValueChange(val);
                      setPhoneNumber(val);
                    }}
                    onSendOtp={() => void orgPhoneOtp.sendOtp()}
                    onOtpChange={orgPhoneOtp.setOtp}
                    onConfirmOtp={() => void orgPhoneOtp.confirmOtp()}
                  />

                  <VerifiedContactField
                    id="edit-org-email"
                    label="Email address"
                    type="email"
                    value={email}
                    placeholder="info@organization.ac.ke"
                    maxLength={255}
                    required={false}
                    showVerify={verificationPolicy.requireEmail && Boolean(email.trim())}
                    canVerify={orgEmailOtp.canVerify}
                    verified={isEmailVerifiedNow}
                    checking={orgEmailOtp.checking}
                    availabilityError={orgEmailOtp.availabilityError}
                    otpSent={orgEmailOtp.otpSent}
                    otp={orgEmailOtp.otp}
                    otpSending={orgEmailOtp.otpSending}
                    otpVerifying={orgEmailOtp.otpVerifying}
                    otpError={orgEmailOtp.otpError}
                    otpPreview={orgEmailOtp.otpPreview}
                    previewHint="Email verification code (preview):"
                    cooldownRemaining={orgEmailOtp.cooldownRemaining}
                    disabled={saving}
                    otpAriaLabel="Organization email verification code"
                    verifiedLabel="Organization email address verified"
                    onChange={(val) => {
                      orgEmailOtp.handleValueChange(val);
                      setEmail(val);
                    }}
                    onSendOtp={() => void orgEmailOtp.sendOtp()}
                    onOtpChange={orgEmailOtp.setOtp}
                    onConfirmOtp={() => void orgEmailOtp.confirmOtp()}
                  />
                </div>
              </div>
            </div>

            <div className="px-6 sm:px-7 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  hydrateForm(organization);
                  setMode('view');
                }}
                className="h-10 px-4 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{saving ? 'Saving…' : 'Save changes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
      <DocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
