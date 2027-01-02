import React from 'react';
import { ArrowRight } from 'lucide-react';
import {
  EmptyState,
  InfoCard,
  SectionCard,
  humanizeStatus,
  statusToneClass,
  type StatusTone,
} from '../ui/index.ts';
import { useRouter } from '../../lib/router.tsx';

export interface DashboardKpi {
  label: string;
  value: string | number | null;
  hint: string;
  path: string;
}

export interface DashboardActionRow {
  id: string;
  title: string;
  meta: string;
  rightText: string;
  rightTone?: 'neutral' | 'good' | 'warn' | 'bad';
  path: string;
  progressRatio?: number;
}

export interface DashboardModuleLink {
  title: string;
  description: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function getEntityInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'D3';
  const parts = cleaned.split(/[\s&.,/()-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export function formatKes(amount: number, currency = 'KES'): string {
  return `${currency} ${Math.round(amount).toLocaleString('en-KE')}`;
}

export function formatKesCents(cents: number, currency = 'KES'): string {
  return `${currency} ${(cents / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60 && diffSec >= 0) return 'Just now';
  if (diffSec < 3600 && diffSec >= 0) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400 && diffSec >= 0) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function humanizeLabel(raw: string | null | undefined): string {
  const base = humanizeStatus(raw);
  if (base === '—') return '—';
  return base
    .replace(/\bOtp\b/gi, 'OTP')
    .replace(/\bLpos\b/gi, 'LPOs')
    .replace(/\bKnec\b/gi, 'KNEC')
    .replace(/\bCba\b/gi, 'CBA')
    .replace(/\bCbc\b/gi, 'CBC')
    .replace(/\bRbac\b/gi, 'RBAC')
    .replace(/\b2fa\b/gi, '2FA')
    .replace(/\bApi\b/gi, 'API');
}

const DASHBOARD_TONE_MAP: Record<NonNullable<DashboardActionRow['rightTone']>, StatusTone> = {
  good: 'positive',
  warn: 'warning',
  bad: 'danger',
  neutral: 'neutral',
};

export function rightToneClass(tone: DashboardActionRow['rightTone']): string {
  return statusToneClass(DASHBOARD_TONE_MAP[tone ?? 'neutral']);
}

export function KpiStrip({ items, loading }: { items: DashboardKpi[]; loading?: boolean }) {
  const { navigate } = useRouter();
  return (
    <section aria-label="Key metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {items.map((kpi) => (
        <InfoCard
          key={kpi.label}
          label={kpi.label}
          value={kpi.value ?? 0}
          hint={kpi.hint}
          loading={loading && kpi.value === null}
          onClick={() => navigate(kpi.path)}
        />
      ))}
    </section>
  );
}

export function ActionListPanel({
  title,
  subtitle,
  viewAllLabel = 'View all',
  viewAllPath,
  rows,
  loading,
  emptyTitle,
  emptyBody,
  emptyActionLabel,
  emptyActionPath,
  className = '',
}: {
  title: string;
  subtitle: string;
  viewAllLabel?: string;
  viewAllPath?: string;
  rows: DashboardActionRow[];
  loading: boolean;
  emptyTitle: string;
  emptyBody: string;
  emptyActionLabel?: string;
  emptyActionPath?: string;
  className?: string;
}) {
  const { navigate } = useRouter();

  return (
    <SectionCard
      title={title}
      subtitle={subtitle}
      className={className}
      actions={
        viewAllPath ? (
          <button
            type="button"
            onClick={() => navigate(viewAllPath)}
            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {viewAllLabel}
          </button>
        ) : undefined
      }
    >
      {loading && rows.length === 0 ? (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="h-3.5 w-40 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-3 w-56 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
              <div className="h-3.5 w-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          compact
          title={emptyTitle}
          description={emptyBody}
          actionLabel={emptyActionLabel && emptyActionPath ? emptyActionLabel : undefined}
          onAction={emptyActionLabel && emptyActionPath ? () => navigate(emptyActionPath) : undefined}
        />
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => navigate(row.path)}
                className="w-full px-5 sm:px-6 py-3.5 flex items-center gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors group cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {row.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {row.meta}
                  </p>
                </div>
                {typeof row.progressRatio === 'number' && (
                  <div className="hidden sm:block w-20 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0">
                    <div
                      className="h-full rounded-full bg-[#228B22]/85 origin-left transition-transform duration-300"
                      style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, row.progressRatio))})` }}
                    />
                  </div>
                )}
                <span
                  className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${rightToneClass(
                    row.rightTone
                  )}`}
                >
                  {row.rightText}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export function QuickModuleGrid({
  title = 'Workspace modules',
  items,
}: {
  title?: string;
  items: DashboardModuleLink[];
}) {
  const { navigate } = useRouter();
  if (items.length === 0) return null;
  const colsClass = items.length <= 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3';

  return (
    <section aria-label={title}>
      <h3 className="font-display text-xs font-semibold text-slate-500 dark:text-slate-400 mb-3">
        {title}
      </h3>
      <div
        className={`border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-200/80 dark:bg-slate-800 overflow-hidden grid grid-cols-1 ${colsClass} gap-px`}
      >
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={`${item.path}-${item.title}`}
              type="button"
              onClick={() => navigate(item.path)}
              className="group bg-white dark:bg-slate-900 p-5 text-left hover:bg-slate-50/90 dark:hover:bg-slate-800/70 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#228B22]"
            >
              <div className="flex items-center justify-between gap-3">
                <Icon className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
              <p className="mt-3 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {item.title}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {item.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
