import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  GitBranch,
  Globe,
  GraduationCap,
  Landmark,
  Loader2,
  Lock,
  Moon,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  UserCircle2,
  Wallet,
} from 'lucide-react';
import type {
  CampusSettings,
  ComplianceSettings,
  FinanceSettings,
  PlatformSettings,
  SchoolSettings,
  ScopedSettingsResponse,
  SettingsCalendarSystem,
  SettingsCurrency,
  SettingsDateFormat,
  SettingsExportFormat,
  SettingsGradingScale,
  SettingsTableDensity,
  OrganizationSettings,
  UserPreferences,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { RequiredAsterisk } from '../components/FormFieldLabel.tsx';
import { LoadingState } from '../components/LoadingState.tsx';
import { TimePicker } from '../components/TimePicker.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { useRouter } from '../lib/router.tsx';

type SettingsTabId =
  | 'preferences'
  | 'platform'
  | 'organization'
  | 'school'
  | 'campus'
  | 'finance'
  | 'compliance';

const TIMEZONE_OPTIONS = [
  { value: 'Africa/Nairobi', label: 'Africa/Nairobi (EAT · UTC+3)' },
  { value: 'Africa/Kampala', label: 'Africa/Kampala (EAT · UTC+3)' },
  { value: 'Africa/Dar_es_Salaam', label: 'Africa/Dar es Salaam (EAT · UTC+3)' },
  { value: 'Africa/Kigali', label: 'Africa/Kigali (CAT · UTC+2)' },
  { value: 'Africa/Lagos', label: 'Africa/Lagos (WAT · UTC+1)' },
  { value: 'Africa/Johannesburg', label: 'Africa/Johannesburg (SAST · UTC+2)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
];

const CURRENCY_OPTIONS: Array<{ value: SettingsCurrency; label: string }> = [
  { value: 'KES', label: 'KES — Kenyan Shilling' },
  { value: 'UGX', label: 'UGX — Ugandan Shilling' },
  { value: 'TZS', label: 'TZS — Tanzanian Shilling' },
  { value: 'USD', label: 'USD — US Dollar' },
];

const DATE_FORMAT_OPTIONS: Array<{ value: SettingsDateFormat; label: string }> = [
  { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (e.g. 27/12/2026)' },
  { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (e.g. 2026-12-27)' },
  { value: 'DD MMM YYYY', label: 'DD MMM YYYY (e.g. 27 Dec 2026)' },
];

const CALENDAR_OPTIONS: Array<{ value: SettingsCalendarSystem; label: string }> = [
  { value: 'CBC_3_TERM', label: 'CBC — 3-Term Calendar' },
  { value: '8_4_4_3_TERM', label: '8-4-4 — 3-Term Calendar' },
  { value: 'IGCSE', label: 'IGCSE — International' },
  { value: 'IB', label: 'IB — International Baccalaureate' },
];

const GRADING_OPTIONS: Array<{ value: SettingsGradingScale; label: string }> = [
  { value: 'CBC_RUBRICS', label: 'Kenya CBE Rubrics (EE1–BE2, 8-level)' },
  { value: 'KCSE_A_E', label: 'KCSE Grade Bands (A – E)' },
  { value: 'PERCENTAGE', label: 'Percentage Score (0 – 100%)' },
];

const INPUT_CLASS =
  'w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:bg-slate-50 disabled:dark:bg-slate-900/60 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors';

const TEXTAREA_CLASS =
  'w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22] disabled:bg-slate-50 disabled:dark:bg-slate-900/60 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors resize-none';

function formatRoleTitle(roleKey: string | null | undefined): string {
  if (!roleKey) return 'Member';
  if (roleKey === 'platform_admin') return 'Platform Admin';
  if (roleKey === 'organization_admin') return 'Organization Admin';
  if (roleKey === 'school_admin') return 'School Admin';
  if (roleKey === 'campus_admin') return 'Campus Admin';
  return roleKey
    .split(/[_-]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

const MAX_PREFIX_LEN = 16;

function normalizeCodeToken(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .replace(/^[-_]+|[-_]+$/g, '');
}

function stripSchoolPrefixFromCampusCode(campusCode: string, schoolCode: string): string {
  const cleanCampus = normalizeCodeToken(campusCode);
  const cleanSchool = normalizeCodeToken(schoolCode);
  if (!cleanCampus || !cleanSchool) return cleanCampus;
  if (cleanCampus.startsWith(`${cleanSchool}-`) || cleanCampus.startsWith(`${cleanSchool}_`)) {
    return cleanCampus.slice(cleanSchool.length + 1);
  }
  return cleanCampus;
}

function clampPrefix(base: string, suffix: string): string {
  const normalizedBase = normalizeCodeToken(base);
  const maxBaseLen = Math.max(1, MAX_PREFIX_LEN - suffix.length);
  const clippedBase = normalizedBase.slice(0, maxBaseLen).replace(/[-_]+$/g, '');
  return `${clippedBase}${suffix}`;
}

interface PrefixSuggestion {
  value: string;
  label: string;
}

function buildPrefixSuggestions(params: {
  kind: 'admission' | 'staff';
  schoolCode: string | null | undefined;
  operatingModel: 'STANDALONE' | 'MULTI_CAMPUS' | null | undefined;
  campusCode: string | null | undefined;
  campusCodes: string[];
}): PrefixSuggestion[] {
  const schoolToken = normalizeCodeToken(params.schoolCode);
  const fallback = params.kind === 'admission' ? 'ADM-' : 'STF-';
  const typeTag = params.kind === 'admission' ? 'ADM' : 'STF';

  if (!schoolToken) {
    return [{ value: fallback, label: 'Standard' }];
  }

  const suggestions: PrefixSuggestion[] = [];
  const seen = new Set<string>();
  const add = (value: string, label: string) => {
    const clean = value.slice(0, MAX_PREFIX_LEN);
    if (!clean || !/^[A-Za-z0-9_-]+$/.test(clean) || seen.has(clean)) return;
    seen.add(clean);
    suggestions.push({ value: clean, label });
  };

  if (params.operatingModel === 'MULTI_CAMPUS') {
    const activeBranch = params.campusCode
      ? stripSchoolPrefixFromCampusCode(params.campusCode, schoolToken)
      : '';
    const sampleBranches = activeBranch
      ? [activeBranch]
      : params.campusCodes
          .map((code) => stripSchoolPrefixFromCampusCode(code, schoolToken))
          .filter(Boolean)
          .slice(0, 2);

    add(clampPrefix(schoolToken, `-${typeTag}-`), 'School-wide');
    for (const branch of sampleBranches) {
      const suffix = params.kind === 'admission' ? '-' : '-S-';
      const combined = `${schoolToken}-${branch}`;
      const val =
        combined.length + suffix.length <= MAX_PREFIX_LEN
          ? `${combined}${suffix}`
          : clampPrefix(branch, `-${typeTag}-`);
      add(val, `Branch ${branch}`);
    }
    if (sampleBranches.length === 0) {
      add(
        clampPrefix(schoolToken, params.kind === 'admission' ? '-BR-' : '-BRS-'),
        'Branch template'
      );
    }
    add(clampPrefix(schoolToken, params.kind === 'admission' ? '-' : '-S-'), 'Short');
  } else {
    add(clampPrefix(schoolToken, `-${typeTag}-`), 'School code');
    add(clampPrefix(schoolToken, params.kind === 'admission' ? '-' : '-S-'), 'Short');
    add(fallback, 'Generic');
  }

  return suggestions;
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-900 dark:text-slate-100">{label}</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] disabled:opacity-50 disabled:cursor-not-allowed mt-0.5 ${
          checked ? 'bg-[#228B22]' : 'bg-slate-200 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

function Field({
  label,
  hint,
  required = false,
  optional = false,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
        {label}
        {required && <RequiredAsterisk />}
        {!required && optional && (
          <span className="ml-1.5 font-normal text-slate-400 dark:text-slate-500">
            optional
          </span>
        )}
      </span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

function SectionCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h3>
        {description && (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function SaveBar({
  dirty,
  saving,
  readOnly,
  onSave,
  onReset,
}: {
  dirty: boolean;
  saving: boolean;
  readOnly?: boolean;
  onSave: () => void;
  onReset: () => void;
}) {
  if (readOnly) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {dirty ? 'You have unsaved changes.' : 'All changes are saved.'}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={onReset}
          className="h-9 px-3.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={onSave}
          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{saving ? 'Saving…' : 'Save changes'}</span>
        </button>
      </div>
    </div>
  );
}

function ScopeHintCard({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-8 text-center">
      <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
        {title}
      </p>
      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
    </div>
  );
}

function equalJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function SettingsPage() {
  const { user, activeContext, activeRoleKey, theme, toggleTheme, setDefaultExportFormat } =
    useAuth();
  const { navigate } = useRouter();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<SettingsTabId>('preferences');
  const [data, setData] = useState<ScopedSettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingScope, setSavingScope] = useState<SettingsTabId | null>(null);

  const [prefDraft, setPrefDraft] = useState<UserPreferences | null>(null);
  const [platformDraft, setPlatformDraft] = useState<PlatformSettings | null>(null);
  const [organizationDraft, setOrganizationDraft] = useState<OrganizationSettings | null>(null);
  const [schoolDraft, setSchoolDraft] = useState<SchoolSettings | null>(null);
  const [campusDraft, setCampusDraft] = useState<CampusSettings | null>(null);
  const [financeDraft, setFinanceDraft] = useState<FinanceSettings | null>(null);
  const [complianceDraft, setComplianceDraft] = useState<ComplianceSettings | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ScopedSettingsResponse>('/settings');
      setData(res);
      setPrefDraft(res.preferences);
      setPlatformDraft(res.platform);
      setOrganizationDraft(res.organization);
      setSchoolDraft(res.school);
      setCampusDraft(res.campus);
      setFinanceDraft(res.finance);
      setComplianceDraft(res.compliance);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadSettings();
  }, [
    loadSettings,
    activeContext?.organizationId,
    activeContext?.schoolId,
    activeContext?.campusId,
    activeRoleKey,
    user?.isPlatformAdmin,
  ]);

  const roleKey = data?.roleKey ?? activeRoleKey ?? (user?.isPlatformAdmin ? 'platform_admin' : null);
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const isAuditor = roleKey === 'auditor';

  const tabs = useMemo(() => {
    const caps = data?.capabilities;
    const list: Array<{
      id: SettingsTabId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      readOnly?: boolean;
    }> = [
      { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
    ];

    if (caps?.canViewPlatform || isPlatformAdmin) {
      list.push({ id: 'platform', label: 'Platform', icon: Globe, readOnly: !caps?.canEditPlatform });
    }
    if (caps?.canViewOrganization || isPlatformAdmin || roleKey === 'organization_admin') {
      list.push({
        id: 'organization',
        label: 'Organization',
        icon: Landmark,
        readOnly: !caps?.canEditOrganization,
      });
    }
    if (
      caps?.canViewSchool ||
      isPlatformAdmin ||
      roleKey === 'organization_admin' ||
      roleKey === 'school_admin' ||
      isAuditor
    ) {
      list.push({
        id: 'school',
        label: 'School',
        icon: Building2,
        readOnly: !caps?.canEditSchool,
      });
    }
    if (
      caps?.canViewCampus ||
      isPlatformAdmin ||
      roleKey === 'organization_admin' ||
      roleKey === 'school_admin' ||
      roleKey === 'campus_admin' ||
      isAuditor
    ) {
      list.push({
        id: 'campus',
        label: 'Branch',
        icon: GitBranch,
        readOnly: !caps?.canEditCampus,
      });
    }
    if (
      caps?.canViewFinance ||
      isPlatformAdmin ||
      roleKey === 'organization_admin' ||
      roleKey === 'school_admin' ||
      roleKey === 'bursar' ||
      isAuditor
    ) {
      list.push({
        id: 'finance',
        label: 'Finance',
        icon: Wallet,
        readOnly: !caps?.canEditFinance,
      });
    }
    if (
      caps?.canViewCompliance ||
      isPlatformAdmin ||
      roleKey === 'organization_admin' ||
      roleKey === 'school_admin' ||
      isAuditor
    ) {
      list.push({
        id: 'compliance',
        label: 'Audit & compliance',
        icon: ShieldCheck,
        readOnly: !caps?.canEditCompliance,
      });
    }

    return list;
  }, [data?.capabilities, isPlatformAdmin, roleKey, isAuditor]);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((t) => t.id === activeTab)) {
      setActiveTab('preferences');
    }
  }, [tabs, activeTab]);

  const activeTabMeta = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  const handleSave = async <T,>(
    scope: SettingsTabId,
    endpoint: string,
    payload: T,
    responseKey: string,
    onSaved: (val: T) => void,
    successMessage: string
  ) => {
    setSavingScope(scope);
    try {
      const res = await apiFetch<Record<string, T>>(endpoint, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const updated = res[responseKey] ?? payload;
      onSaved(updated);
      notify('success', successMessage);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingScope(null);
    }
  };

  return (
    <AppShell title="Settings">
      {loading || !data ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <LoadingState
            variant="page"
            label="Loading settings…"
            description="Fetching configuration for your current role and workspace."
          />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Header Banner */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Workspace settings
                </h2>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] text-[11px] font-medium">
                  {formatRoleTitle(roleKey)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {data.context.campusName
                  ? `${data.context.schoolName ?? ''} · ${data.context.campusName}`
                  : data.context.schoolName
                    ? `${data.context.organizationName ?? ''} · ${data.context.schoolName}`
                    : data.context.organizationName ?? 'Platform-wide scope'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/app/account')}
              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <UserCircle2 className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <span>Profile &amp; security</span>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            </button>
          </section>

          {/* 2-Column Settings Shell */}
          <div className="grid grid-cols-1 lg:grid-cols-[232px_minmax(0,1fr)] gap-6 items-start">
            {/* Navigation Rail (desktop vertical, mobile horizontal scroll) */}
            <nav
              aria-label="Settings sections"
              className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0 lg:sticky lg:top-20"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`group flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 text-left ${
                      active
                        ? 'bg-[#228B22]/10 text-[#1B6E1B] dark:bg-[#228B22]/20 dark:text-[#4ade80]'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                            : 'text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                        }`}
                      />
                      <span>{tab.label}</span>
                    </span>
                    {tab.readOnly && (
                      <Lock
                        className="w-3 h-3 text-slate-400 shrink-0"
                        aria-label="Read-only"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Content Area */}
            <div className="max-w-3xl space-y-5 min-w-0">
              {activeTabMeta?.readOnly && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 px-4 py-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span>You have read-only access to these settings under your current role.</span>
                </div>
              )}

              {/* PREFERENCES (ALL ROLES) */}
              {activeTab === 'preferences' && prefDraft && (
                <>
                  <SectionCard
                    title="Appearance & locale"
                    description="Personal display defaults applied to your account across every workspace."
                  >
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                        <div>
                          <p className="text-xs font-medium text-slate-900 dark:text-slate-100">
                            Color theme
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Currently using {theme === 'dark' ? 'Dark' : 'Light'} appearance.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={toggleTheme}
                          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-2 transition-colors"
                        >
                          {theme === 'dark' ? (
                            <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          ) : (
                            <Moon className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          )}
                          <span>Switch to {theme === 'dark' ? 'Light' : 'Dark'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Timezone" required hint="Used for timestamps and spreadsheet exports.">
                          <select
                            required
                            aria-required="true"
                            className={INPUT_CLASS}
                            value={prefDraft.timezone}
                            onChange={(e) => setPrefDraft({ ...prefDraft, timezone: e.target.value })}
                          >
                            {TIMEZONE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>

                        <Field label="Date format" required>
                          <select
                            required
                            aria-required="true"
                            className={INPUT_CLASS}
                            value={prefDraft.dateFormat}
                            onChange={(e) =>
                              setPrefDraft({
                                ...prefDraft,
                                dateFormat: e.target.value as SettingsDateFormat,
                              })
                            }
                          >
                            {DATE_FORMAT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>

                      <Field label="Table row density" required>
                        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                          {(['comfortable', 'compact'] as SettingsTableDensity[]).map((density) => {
                            const selected = prefDraft.tableDensity === density;
                            return (
                              <button
                                key={density}
                                type="button"
                                onClick={() => setPrefDraft({ ...prefDraft, tableDensity: density })}
                                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                                  selected
                                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                                }`}
                              >
                                {density}
                              </button>
                            );
                          })}
                        </div>
                      </Field>
                    </div>
                  </SectionCard>

                  <SectionCard
                    title="Notifications"
                    description="Choose which account and workspace emails you want to receive."
                  >
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      <ToggleRow
                        label="Weekly summary digest"
                        description="Receive a concise weekly recap of updates relevant to your role."
                        checked={prefDraft.emailDigest}
                        onChange={(v) => setPrefDraft({ ...prefDraft, emailDigest: v })}
                      />
                      <ToggleRow
                        label="Security & sign-in alerts"
                        description="Get notified when a new device signs into your account or 2FA changes."
                        checked={prefDraft.securityAlerts}
                        onChange={(v) => setPrefDraft({ ...prefDraft, securityAlerts: v })}
                      />
                      <ToggleRow
                        label="Role & assignment updates"
                        description="Be alerted when your school, branch, class, or role assignments change."
                        checked={prefDraft.assignmentAlerts}
                        onChange={(v) => setPrefDraft({ ...prefDraft, assignmentAlerts: v })}
                      />
                    </div>
                  </SectionCard>

                  <SectionCard
                    title="Your active access"
                    description="Snapshot of your current role scope. Manage passwords, 2FA, and sessions on the Account page."
                  >
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Account</dt>
                        <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100 truncate">
                          {user?.email}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Active role</dt>
                        <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                          {formatRoleTitle(roleKey)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                        <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                          {data.context.organizationName ?? 'All Organizations'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500 dark:text-slate-400">School / Branch</dt>
                        <dd className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                          {data.context.campusName
                            ? `${data.context.schoolName ?? ''} · ${data.context.campusName}`
                            : data.context.schoolName ?? 'All Schools'}
                        </dd>
                      </div>
                    </dl>
                  </SectionCard>

                  <SaveBar
                    dirty={!equalJson(prefDraft, data.preferences)}
                    saving={savingScope === 'preferences'}
                    onReset={() => setPrefDraft(data.preferences)}
                    onSave={() =>
                      void handleSave(
                        'preferences',
                        '/settings/preferences',
                        prefDraft,
                        'preferences',
                        (updated) => {
                          setData((prev) => (prev ? { ...prev, preferences: updated } : prev));
                          setPrefDraft(updated);
                        },
                        'Preferences saved.'
                      )
                    }
                  />
                </>
              )}

              {/* PLATFORM (PLATFORM ADMIN ONLY) */}
              {activeTab === 'platform' && platformDraft && (
                <>
                  <SectionCard
                    title="Platform identity & onboarding"
                    description="Global configuration governing all organizations on Darasa360°."
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Platform name" required={data.capabilities.canEditPlatform}>
                        <input
                          type="text"
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          className={INPUT_CLASS}
                          value={platformDraft.platformName}
                          onChange={(e) =>
                            setPlatformDraft({ ...platformDraft, platformName: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Support email" required={data.capabilities.canEditPlatform}>
                        <input
                          type="email"
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          className={INPUT_CLASS}
                          value={platformDraft.supportEmail}
                          onChange={(e) =>
                            setPlatformDraft({ ...platformDraft, supportEmail: e.target.value })
                          }
                        />
                      </Field>
                      <Field label="Default export filename timezone" required={data.capabilities.canEditPlatform}>
                        <select
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          className={INPUT_CLASS}
                          value={platformDraft.exportTimezone}
                          onChange={(e) =>
                            setPlatformDraft({ ...platformDraft, exportTimezone: e.target.value })
                          }
                        >
                          {TIMEZONE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field
                        label="User ID prefix"
                        required={data.capabilities.canEditPlatform}
                        hint={`Preview: ${(platformDraft.userPrefix || 'USR-').trim().toUpperCase()}0001`}
                      >
                        <input
                          type="text"
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          maxLength={16}
                          placeholder="USR-"
                          className={`${INPUT_CLASS} font-mono uppercase`}
                          value={platformDraft.userPrefix ?? 'USR-'}
                          onChange={(e) =>
                            setPlatformDraft({
                              ...platformDraft,
                              userPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                            })
                          }
                        />
                      </Field>
                    </div>
                  </SectionCard>

                  <SectionCard
                    title="Default organization quotas"
                    description="Baseline limits applied when provisioning new organizations."
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Max schools per organization" required={data.capabilities.canEditPlatform}>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          className={INPUT_CLASS}
                          value={platformDraft.defaultMaxSchoolsPerOrganization}
                          onChange={(e) =>
                            setPlatformDraft({
                              ...platformDraft,
                              defaultMaxSchoolsPerOrganization: Number(e.target.value) || 1,
                            })
                          }
                        />
                      </Field>
                      <Field label="Max branches per school" required={data.capabilities.canEditPlatform}>
                        <input
                          type="number"
                          min={1}
                          max={200}
                          required={data.capabilities.canEditPlatform}
                          aria-required={data.capabilities.canEditPlatform || undefined}
                          className={INPUT_CLASS}
                          value={platformDraft.defaultMaxCampusesPerSchool}
                          onChange={(e) =>
                            setPlatformDraft({
                              ...platformDraft,
                              defaultMaxCampusesPerSchool: Number(e.target.value) || 1,
                            })
                          }
                        />
                      </Field>
                    </div>
                  </SectionCard>

                  <SectionCard title="Registration & availability">
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      <ToggleRow
                        label="Allow self-service registration"
                        description="Let new administrators create accounts and register an organization without an invitation."
                        checked={platformDraft.allowSelfRegistration}
                        onChange={(v) =>
                          setPlatformDraft({ ...platformDraft, allowSelfRegistration: v })
                        }
                      />
                      <ToggleRow
                        label="Require email verification"
                        description="Users must confirm their email address before accessing protected workspaces."
                        checked={platformDraft.requireEmailVerification}
                        onChange={(v) =>
                          setPlatformDraft({ ...platformDraft, requireEmailVerification: v })
                        }
                      />
                      <ToggleRow
                        label="Require email verification on forms"
                        description="When enabled, forms requiring an email address (organizations, schools, staff, and memberships) must verify it with an OTP code. When off, the Verify button is hidden."
                        checked={platformDraft.requireSchoolEmailVerification}
                        onChange={(v) =>
                          setPlatformDraft({
                            ...platformDraft,
                            requireSchoolEmailVerification: v,
                          })
                        }
                      />
                      <ToggleRow
                        label="Require phone verification on forms"
                        description="When enabled, forms requiring a phone number (organizations, schools, and guardians) must verify it with an OTP code. When off, the Verify button is hidden."
                        checked={platformDraft.requireSchoolPhoneVerification}
                        onChange={(v) =>
                          setPlatformDraft({
                            ...platformDraft,
                            requireSchoolPhoneVerification: v,
                          })
                        }
                      />
                      <ToggleRow
                        label="Maintenance mode banner"
                        description="Display a platform-wide notice during scheduled maintenance windows."
                        checked={platformDraft.maintenanceMode}
                        onChange={(v) =>
                          setPlatformDraft({ ...platformDraft, maintenanceMode: v })
                        }
                      />
                    </div>
                    {platformDraft.maintenanceMode && (
                      <div className="mt-4">
                        <Field label="Maintenance banner message" optional={data.capabilities.canEditPlatform}>
                          <textarea
                            rows={2}
                            maxLength={240}
                            className={TEXTAREA_CLASS}
                            placeholder="Scheduled maintenance on Sunday 02:00 – 03:00 EAT."
                            value={platformDraft.maintenanceMessage}
                            onChange={(e) =>
                              setPlatformDraft({
                                ...platformDraft,
                                maintenanceMessage: e.target.value,
                              })
                            }
                          />
                        </Field>
                      </div>
                    )}
                  </SectionCard>

                  <SaveBar
                    dirty={!equalJson(platformDraft, data.platform)}
                    saving={savingScope === 'platform'}
                    onReset={() => setPlatformDraft(data.platform)}
                    onSave={() =>
                      void handleSave(
                        'platform',
                        '/settings/platform',
                        platformDraft,
                        'platform',
                        (updated) => {
                          setData((prev) => (prev ? { ...prev, platform: updated } : prev));
                          setPlatformDraft(updated);
                        },
                        'Platform settings saved.'
                      )
                    }
                  />
                </>
              )}

              {/* ORGANIZATION (PLATFORM ADMIN, ORG ADMIN, AUDITOR READ-ONLY) */}
              {activeTab === 'organization' &&
                (!organizationDraft ? (
                  <ScopeHintCard
                    title="Select an organization first"
                    description="Choose a specific organization from the header switcher to view or update its organization-level defaults."
                  />
                ) : (
                  <>
                    <SectionCard
                      title="Organization defaults"
                      description={`Applies to ${data.context.organizationName ?? 'this organization'} across all schools and branches.`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Organization timezone" required={data.capabilities.canEditOrganization}>
                          <select
                            required={data.capabilities.canEditOrganization}
                            aria-required={data.capabilities.canEditOrganization || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditOrganization}
                            value={organizationDraft.timezone}
                            onChange={(e) =>
                              setOrganizationDraft({ ...organizationDraft, timezone: e.target.value })
                            }
                          >
                            {TIMEZONE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Default currency" required={data.capabilities.canEditOrganization}>
                          <select
                            required={data.capabilities.canEditOrganization}
                            aria-required={data.capabilities.canEditOrganization || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditOrganization}
                            value={organizationDraft.currency}
                            onChange={(e) =>
                              setOrganizationDraft({
                                ...organizationDraft,
                                currency: e.target.value as SettingsCurrency,
                              })
                            }
                          >
                            {CURRENCY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Academic calendar system" required={data.capabilities.canEditOrganization}>
                          <select
                            required={data.capabilities.canEditOrganization}
                            aria-required={data.capabilities.canEditOrganization || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditOrganization}
                            value={organizationDraft.calendarSystem}
                            onChange={(e) =>
                              setOrganizationDraft({
                                ...organizationDraft,
                                calendarSystem: e.target.value as SettingsCalendarSystem,
                              })
                            }
                          >
                            {CALENDAR_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Session timeout (minutes)" required={data.capabilities.canEditOrganization} hint="Between 15 and 1440 minutes.">
                          <input
                            type="number"
                            min={15}
                            max={1440}
                            required={data.capabilities.canEditOrganization}
                            aria-required={data.capabilities.canEditOrganization || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditOrganization}
                            value={organizationDraft.sessionTimeoutMinutes}
                            onChange={(e) =>
                              setOrganizationDraft({
                                ...organizationDraft,
                                sessionTimeoutMinutes: Number(e.target.value) || 480,
                              })
                            }
                          />
                        </Field>
                      </div>
                    </SectionCard>

                    <SectionCard title="Security & export policies">
                      <div className="mb-4 max-w-xs">
                        <Field
                          label="Default export format"
                          required={data.capabilities.canEditOrganization}
                          hint="Controls which format option(s) appear in table export menus."
                        >
                          <select
                            required={data.capabilities.canEditOrganization}
                            aria-required={data.capabilities.canEditOrganization || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditOrganization}
                            value={organizationDraft.defaultExportFormat}
                            onChange={(e) =>
                              setOrganizationDraft({
                                ...organizationDraft,
                                defaultExportFormat: e.target.value as SettingsExportFormat,
                              })
                            }
                          >
                            <option value="both">Both (Excel & CSV)</option>
                            <option value="xlsx">Excel Workbook (.xlsx)</option>
                            <option value="csv">CSV Spreadsheet (.csv)</option>
                          </select>
                        </Field>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <ToggleRow
                          label="Require 2FA for administrators"
                          description="Encourage or enforce two-factor authentication for org, school, and campus admins."
                          checked={organizationDraft.requireAdminTwoFactor}
                          disabled={!data.capabilities.canEditOrganization}
                          onChange={(v) =>
                            setOrganizationDraft({ ...organizationDraft, requireAdminTwoFactor: v })
                          }
                        />
                        <ToggleRow
                          label="Include metadata header in Excel exports"
                          description="Add organization name, export date, active filters, and exporter email to workbooks."
                          checked={organizationDraft.includeExportMetadata}
                          disabled={!data.capabilities.canEditOrganization}
                          onChange={(v) =>
                            setOrganizationDraft({ ...organizationDraft, includeExportMetadata: v })
                          }
                        />
                      </div>
                    </SectionCard>

                    <SaveBar
                      readOnly={!data.capabilities.canEditOrganization}
                      dirty={!equalJson(organizationDraft, data.organization)}
                      saving={savingScope === 'organization'}
                      onReset={() => setOrganizationDraft(data.organization)}
                      onSave={() =>
                        void handleSave(
                          'organization',
                          '/settings/organization',
                          organizationDraft,
                          'organization',
                          (updated) => {
                            setData((prev) => (prev ? { ...prev, organization: updated } : prev));
                            setOrganizationDraft(updated);
                            setDefaultExportFormat(updated.defaultExportFormat);
                          },
                          'Organization settings saved.'
                        )
                      }
                    />
                  </>
                ))}

              {/* SCHOOL (PLATFORM, ORG, SCHOOL ADMIN, AUDITOR READ-ONLY) */}
              {activeTab === 'school' &&
                (!schoolDraft ? (
                  <ScopeHintCard
                    title="Select a school first"
                    description="Pick a specific school from the header switcher to configure its numbering prefixes, grading scale, and guardian notifications."
                  />
                ) : (
                  <>
                    {(() => {
                      const schoolCode = data.context.schoolCode ?? null;
                      const operatingModel = data.context.schoolOperatingModel ?? null;
                      const campusCode = data.context.campusCode ?? null;
                      const campusCodes = data.context.campusCodes ?? [];
                      const isMultiCampus = operatingModel === 'MULTI_CAMPUS';
                      const canEditSchool = data.capabilities.canEditSchool;

                      const admissionSuggestions = buildPrefixSuggestions({
                        kind: 'admission',
                        schoolCode,
                        operatingModel,
                        campusCode,
                        campusCodes,
                      });
                      const staffSuggestions = buildPrefixSuggestions({
                        kind: 'staff',
                        schoolCode,
                        operatingModel,
                        campusCode,
                        campusCodes,
                      });

                      const schoolMetaParts = [
                        schoolCode,
                        operatingModel ? (isMultiCampus ? 'Multi-campus' : 'Standalone') : null,
                      ].filter(Boolean);
                      const schoolMetaLabel =
                        schoolMetaParts.length > 0 ? ` (${schoolMetaParts.join(' · ')})` : '';
                      const accessNote = canEditSchool
                        ? 'Editable by School, Organization, or Platform Admins.'
                        : 'Read-only for your role.';

                      const renderPrefixField = (opts: {
                        id: string;
                        label: string;
                        value: string;
                        sampleSeq: string;
                        suggestions: PrefixSuggestion[];
                        required?: boolean;
                        onChange: (next: string) => void;
                      }) => (
                        <div className="space-y-1.5">
                          <label
                            htmlFor={opts.id}
                            className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            <span>
                              {opts.label}
                              {opts.required && <RequiredAsterisk />}
                            </span>
                            <span className="text-[11px] font-normal font-mono text-slate-400 dark:text-slate-500">
                              {(opts.value || opts.suggestions[0]?.value || 'ADM-') + opts.sampleSeq}
                            </span>
                          </label>
                          <input
                            id={opts.id}
                            type="text"
                            required={opts.required}
                            aria-required={opts.required || undefined}
                            maxLength={MAX_PREFIX_LEN}
                            placeholder={opts.suggestions[0]?.value}
                            className={`${INPUT_CLASS} font-mono`}
                            disabled={!canEditSchool}
                            value={opts.value}
                            onChange={(e) => opts.onChange(e.target.value)}
                          />
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {isMultiCampus ? 'Suggestions (editable):' : 'Suggestions:'}
                            </span>
                            {opts.suggestions.map((suggestion) => {
                              const isSelected = opts.value === suggestion.value;
                              return (
                                <button
                                  key={`${opts.id}-${suggestion.value}`}
                                  type="button"
                                  disabled={!canEditSchool}
                                  title={`${suggestion.label} — click to use and customize`}
                                  onClick={() => opts.onChange(suggestion.value)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
                                    isSelected
                                      ? 'border-[#228B22] bg-[#228B22]/10 text-[#1B6E1B] dark:text-emerald-300 font-medium'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:border-[#228B22]/60 hover:bg-[#228B22]/5'
                                  }`}
                                >
                                  <span>{suggestion.value}</span>
                                  <span className="font-sans text-[10px] text-slate-400 dark:text-slate-500">
                                    {suggestion.label}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );

                      return (
                        <SectionCard
                          title="Numbering & academics"
                          description={`Configured for ${data.context.schoolName ?? 'this school'}${schoolMetaLabel}. ${accessNote}`}
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {renderPrefixField({
                              id: 'school-admission-prefix',
                              label: 'Student admission prefix',
                              value: schoolDraft.admissionPrefix,
                              sampleSeq: '0001',
                              suggestions: admissionSuggestions,
                              required: canEditSchool,
                              onChange: (next) =>
                                setSchoolDraft({ ...schoolDraft, admissionPrefix: next }),
                            })}
                            {renderPrefixField({
                              id: 'school-staff-prefix',
                              label: 'Staff number prefix',
                              value: schoolDraft.staffPrefix,
                              sampleSeq: '0042',
                              suggestions: staffSuggestions,
                              required: canEditSchool,
                              onChange: (next) =>
                                setSchoolDraft({ ...schoolDraft, staffPrefix: next }),
                            })}
                        <Field label="Default grading scale" required={canEditSchool}>
                          <select
                            required={canEditSchool}
                            aria-required={canEditSchool || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditSchool}
                            value={schoolDraft.gradingScale}
                            onChange={(e) =>
                              setSchoolDraft({
                                ...schoolDraft,
                                gradingScale: e.target.value as SettingsGradingScale,
                              })
                            }
                          >
                            {GRADING_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Pass mark threshold (%)" required={canEditSchool}>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            required={canEditSchool}
                            aria-required={canEditSchool || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditSchool}
                            value={schoolDraft.passingScorePercent}
                            onChange={(e) =>
                              setSchoolDraft({
                                ...schoolDraft,
                                passingScorePercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                              })
                            }
                          />
                        </Field>
                        <Field label="Daily attendance cutoff time" required={canEditSchool}>
                          <TimePicker
                            required={canEditSchool}
                            disabled={!data.capabilities.canEditSchool}
                            value={schoolDraft.attendanceCutoffTime}
                            showTimezoneBadge="EAT"
                            timezone={organizationDraft?.timezone ?? 'Africa/Nairobi'}
                            presets={[
                              { label: '07:45', value: '07:45' },
                              { label: '08:00', value: '08:00' },
                              { label: '08:15', value: '08:15' },
                              { label: '08:30', value: '08:30' },
                              { label: '09:00', value: '09:00' },
                            ]}
                            ariaLabel="Daily attendance cutoff time"
                            onChange={(next) =>
                              setSchoolDraft({
                                ...schoolDraft,
                                attendanceCutoffTime: next,
                              })
                            }
                          />
                        </Field>
                      </div>
                    </SectionCard>
                      );
                    })()}

                    <SectionCard title="Guardian communications">
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <ToggleRow
                          label="Absence alerts"
                          description="Automatically notify primary guardians when a student is marked absent."
                          checked={schoolDraft.notifyGuardiansOnAbsence}
                          disabled={!data.capabilities.canEditSchool}
                          onChange={(v) =>
                            setSchoolDraft({ ...schoolDraft, notifyGuardiansOnAbsence: v })
                          }
                        />
                        <ToggleRow
                          label="Fee reminder notifications"
                          description="Send scheduled reminders to guardians for upcoming or overdue balances."
                          checked={schoolDraft.notifyGuardiansOnFees}
                          disabled={!data.capabilities.canEditSchool}
                          onChange={(v) =>
                            setSchoolDraft({ ...schoolDraft, notifyGuardiansOnFees: v })
                          }
                        />
                      </div>
                    </SectionCard>

                    <SaveBar
                      readOnly={!data.capabilities.canEditSchool}
                      dirty={!equalJson(schoolDraft, data.school)}
                      saving={savingScope === 'school'}
                      onReset={() => setSchoolDraft(data.school)}
                      onSave={() =>
                        void handleSave(
                          'school',
                          '/settings/school',
                          schoolDraft,
                          'school',
                          (updated) => {
                            setData((prev) => (prev ? { ...prev, school: updated } : prev));
                            setSchoolDraft(updated);
                          },
                          'School settings saved.'
                        )
                      }
                    />
                  </>
                ))}

              {/* BRANCH / CAMPUS (PLATFORM, ORG, SCHOOL, CAMPUS ADMIN, AUDITOR READ-ONLY) */}
              {activeTab === 'campus' &&
                (!campusDraft ? (
                  <ScopeHintCard
                    title="Select a branch first"
                    description="Choose a school and branch from the header switchers to configure campus operating hours, capacity, and front-desk contacts."
                  />
                ) : (
                  <>
                    <SectionCard
                      title="Branch operations"
                      description={`Applies to ${data.context.campusName ?? 'this branch'}.`}
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Opening time" required={data.capabilities.canEditCampus}>
                          <TimePicker
                            required={data.capabilities.canEditCampus}
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.openingTime}
                            showTimezoneBadge="EAT"
                            timezone={organizationDraft?.timezone ?? 'Africa/Nairobi'}
                            presets={[
                              { label: '06:30', value: '06:30' },
                              { label: '07:00', value: '07:00' },
                              { label: '07:30', value: '07:30' },
                              { label: '08:00', value: '08:00' },
                            ]}
                            ariaLabel="Opening time"
                            onChange={(next) =>
                              setCampusDraft({ ...campusDraft, openingTime: next })
                            }
                          />
                        </Field>
                        <Field label="Closing time" required={data.capabilities.canEditCampus}>
                          <TimePicker
                            required={data.capabilities.canEditCampus}
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.closingTime}
                            showTimezoneBadge="EAT"
                            timezone={organizationDraft?.timezone ?? 'Africa/Nairobi'}
                            presets={[
                              { label: '15:30', value: '15:30' },
                              { label: '16:00', value: '16:00' },
                              { label: '16:30', value: '16:30' },
                              { label: '17:00', value: '17:00' },
                              { label: '18:00', value: '18:00' },
                            ]}
                            ariaLabel="Closing time"
                            onChange={(next) =>
                              setCampusDraft({ ...campusDraft, closingTime: next })
                            }
                          />
                        </Field>
                        <Field label="Default class capacity" required={data.capabilities.canEditCampus}>
                          <input
                            type="number"
                            min={5}
                            max={200}
                            required={data.capabilities.canEditCampus}
                            aria-required={data.capabilities.canEditCampus || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.defaultClassCapacity}
                            onChange={(e) =>
                              setCampusDraft({
                                ...campusDraft,
                                defaultClassCapacity: Number(e.target.value) || 35,
                              })
                            }
                          />
                        </Field>
                        <Field label="Late arrival grace period (mins)" required={data.capabilities.canEditCampus}>
                          <input
                            type="number"
                            min={0}
                            max={120}
                            required={data.capabilities.canEditCampus}
                            aria-required={data.capabilities.canEditCampus || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.lateGraceMinutes}
                            onChange={(e) =>
                              setCampusDraft({
                                ...campusDraft,
                                lateGraceMinutes: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </Field>
                        <Field label="Front desk email" optional={data.capabilities.canEditCampus}>
                          <input
                            type="email"
                            className={INPUT_CLASS}
                            placeholder="desk@school.ac.ke"
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.deskEmail}
                            onChange={(e) =>
                              setCampusDraft({ ...campusDraft, deskEmail: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="Front desk phone" optional={data.capabilities.canEditCampus}>
                          <input
                            type="tel"
                            className={INPUT_CLASS}
                            placeholder="+254 700 000 000"
                            disabled={!data.capabilities.canEditCampus}
                            value={campusDraft.deskPhone}
                            onChange={(e) =>
                              setCampusDraft({ ...campusDraft, deskPhone: e.target.value })
                            }
                          />
                        </Field>
                      </div>
                      <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                        <ToggleRow
                          label="Gate check-in policy"
                          description="Require students and visitors to log arrival time at the campus gate."
                          checked={campusDraft.gateCheckInEnabled}
                          disabled={!data.capabilities.canEditCampus}
                          onChange={(v) =>
                            setCampusDraft({ ...campusDraft, gateCheckInEnabled: v })
                          }
                        />
                      </div>
                    </SectionCard>

                    <SaveBar
                      readOnly={!data.capabilities.canEditCampus}
                      dirty={!equalJson(campusDraft, data.campus)}
                      saving={savingScope === 'campus'}
                      onReset={() => setCampusDraft(data.campus)}
                      onSave={() =>
                        void handleSave(
                          'campus',
                          '/settings/campus',
                          campusDraft,
                          'campus',
                          (updated) => {
                            setData((prev) => (prev ? { ...prev, campus: updated } : prev));
                            setCampusDraft(updated);
                          },
                          'Branch settings saved.'
                        )
                      }
                    />
                  </>
                ))}

              {/* FINANCE (PLATFORM, ORG, SCHOOL, BURSAR, AUDITOR READ-ONLY) */}
              {activeTab === 'finance' &&
                (!financeDraft ? (
                  <ScopeHintCard
                    title="Select an organization or school"
                    description="Choose an organization or school from the header switcher to configure fee billing defaults and payment channels."
                  />
                ) : (
                  <>
                    <SectionCard
                      title="Billing & receipts"
                      description="Default currency, receipt numbering, and grace windows for fee collection."
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <Field label="Currency" required={data.capabilities.canEditFinance}>
                          <select
                            required={data.capabilities.canEditFinance}
                            aria-required={data.capabilities.canEditFinance || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditFinance}
                            value={financeDraft.currency}
                            onChange={(e) =>
                              setFinanceDraft({
                                ...financeDraft,
                                currency: e.target.value as SettingsCurrency,
                              })
                            }
                          >
                            {CURRENCY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Receipt prefix" required={data.capabilities.canEditFinance}>
                          <input
                            type="text"
                            maxLength={16}
                            required={data.capabilities.canEditFinance}
                            aria-required={data.capabilities.canEditFinance || undefined}
                            className={`${INPUT_CLASS} font-mono`}
                            disabled={!data.capabilities.canEditFinance}
                            value={financeDraft.receiptPrefix}
                            onChange={(e) =>
                              setFinanceDraft({ ...financeDraft, receiptPrefix: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="Late fee grace (days)" required={data.capabilities.canEditFinance}>
                          <input
                            type="number"
                            min={0}
                            max={180}
                            required={data.capabilities.canEditFinance}
                            aria-required={data.capabilities.canEditFinance || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditFinance}
                            value={financeDraft.lateFeeGraceDays}
                            onChange={(e) =>
                              setFinanceDraft({
                                ...financeDraft,
                                lateFeeGraceDays: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </Field>
                      </div>
                    </SectionCard>

                    <SectionCard title="Payment channels & receipts">
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <ToggleRow
                          label="M-Pesa Paybill / Till"
                          description="Accept mobile money payments matched against student admission numbers."
                          checked={financeDraft.mpesaEnabled}
                          disabled={!data.capabilities.canEditFinance}
                          onChange={(v) => setFinanceDraft({ ...financeDraft, mpesaEnabled: v })}
                        />
                        <ToggleRow
                          label="Bank transfer"
                          description="Enable direct bank deposits and EFT reference reconciliation."
                          checked={financeDraft.bankTransferEnabled}
                          disabled={!data.capabilities.canEditFinance}
                          onChange={(v) =>
                            setFinanceDraft({ ...financeDraft, bankTransferEnabled: v })
                          }
                        />
                        <ToggleRow
                          label="Cash at bursar desk"
                          description="Allow recording manual cash payments with printed receipt numbers."
                          checked={financeDraft.cashEnabled}
                          disabled={!data.capabilities.canEditFinance}
                          onChange={(v) => setFinanceDraft({ ...financeDraft, cashEnabled: v })}
                        />
                        <ToggleRow
                          label="Card payments"
                          description="Enable debit/credit card settlement where a gateway is connected."
                          checked={financeDraft.cardEnabled}
                          disabled={!data.capabilities.canEditFinance}
                          onChange={(v) => setFinanceDraft({ ...financeDraft, cardEnabled: v })}
                        />
                        <ToggleRow
                          label="Auto-send payment receipts"
                          description="Email digital receipts to primary guardians as soon as payments post."
                          checked={financeDraft.autoSendReceipts}
                          disabled={!data.capabilities.canEditFinance}
                          onChange={(v) =>
                            setFinanceDraft({ ...financeDraft, autoSendReceipts: v })
                          }
                        />
                      </div>
                    </SectionCard>

                    <SaveBar
                      readOnly={!data.capabilities.canEditFinance}
                      dirty={!equalJson(financeDraft, data.finance)}
                      saving={savingScope === 'finance'}
                      onReset={() => setFinanceDraft(data.finance)}
                      onSave={() =>
                        void handleSave(
                          'finance',
                          '/settings/finance',
                          financeDraft,
                          'finance',
                          (updated) => {
                            setData((prev) => (prev ? { ...prev, finance: updated } : prev));
                            setFinanceDraft(updated);
                          },
                          'Finance settings saved.'
                        )
                      }
                    />
                  </>
                ))}

              {/* AUDIT & COMPLIANCE (PLATFORM, ORG, SCHOOL ADMIN, AUDITOR READ-ONLY) */}
              {activeTab === 'compliance' &&
                (!complianceDraft ? (
                  <ScopeHintCard
                    title="Select an organization first"
                    description="Choose an organization from the header switcher to review its audit retention and export compliance controls."
                  />
                ) : (
                  <>
                    <SectionCard
                      title="Retention & governance"
                      description="Immutable audit trail and data export safeguards for your organization."
                    >
                      <div className="mb-5 max-w-xs">
                        <Field label="Audit log retention period" required={data.capabilities.canEditCompliance}>
                          <select
                            required={data.capabilities.canEditCompliance}
                            aria-required={data.capabilities.canEditCompliance || undefined}
                            className={INPUT_CLASS}
                            disabled={!data.capabilities.canEditCompliance}
                            value={complianceDraft.auditRetentionDays}
                            onChange={(e) =>
                              setComplianceDraft({
                                ...complianceDraft,
                                auditRetentionDays: Number(e.target.value),
                              })
                            }
                          >
                            <option value={90}>90 days</option>
                            <option value={180}>180 days</option>
                            <option value={365}>1 year (365 days)</option>
                            <option value={730}>2 years (730 days)</option>
                            <option value={1825}>5 years (1825 days)</option>
                          </select>
                        </Field>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        <ToggleRow
                          label="Watermark exported spreadsheets"
                          description="Stamp exporter identity, timestamp, and active scope on downloaded Excel reports."
                          checked={complianceDraft.watermarkExports}
                          disabled={!data.capabilities.canEditCompliance}
                          onChange={(v) =>
                            setComplianceDraft({ ...complianceDraft, watermarkExports: v })
                          }
                        />
                        <ToggleRow
                          label="Require reason for role changes"
                          description="Prompt administrators to document a note when changing privileges or deactivating accounts."
                          checked={complianceDraft.requireChangeReason}
                          disabled={!data.capabilities.canEditCompliance}
                          onChange={(v) =>
                            setComplianceDraft({ ...complianceDraft, requireChangeReason: v })
                          }
                        />
                        <ToggleRow
                          label="Sensitive action alerts"
                          description="Notify administrators when bulk exports, permission edits, or cross-branch moves occur."
                          checked={complianceDraft.alertOnSensitiveAction}
                          disabled={!data.capabilities.canEditCompliance}
                          onChange={(v) =>
                            setComplianceDraft({ ...complianceDraft, alertOnSensitiveAction: v })
                          }
                        />
                      </div>
                    </SectionCard>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Review immutable audit trail
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Every settings update is recorded with actor, scope, and timestamp.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/app/audit')}
                        className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <span>Open Audit Logs</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <SaveBar
                      readOnly={!data.capabilities.canEditCompliance}
                      dirty={!equalJson(complianceDraft, data.compliance)}
                      saving={savingScope === 'compliance'}
                      onReset={() => setComplianceDraft(data.compliance)}
                      onSave={() =>
                        void handleSave(
                          'compliance',
                          '/settings/compliance',
                          complianceDraft,
                          'compliance',
                          (updated) => {
                            setData((prev) => (prev ? { ...prev, compliance: updated } : prev));
                            setComplianceDraft(updated);
                          },
                          'Compliance settings saved.'
                        )
                      }
                    />
                  </>
                ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
