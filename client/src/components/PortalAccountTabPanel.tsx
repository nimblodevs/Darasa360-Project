import { CheckCircle2, ExternalLink, UserPlus } from 'lucide-react';
import type { GuardianAccountSummary } from '@shared/types.ts';

export interface PortalAccountTabPanelProps {
  entityLabel: string;
  entityName: string;
  account: GuardianAccountSummary | null | undefined;
  canCreateUser: boolean;
  canOpenAccount?: boolean;
  isArchived?: boolean;
  description?: string;
  onOpenAccount: (userId: string) => void;
  onCreateAccount: () => void;
}

export function PortalAccountTabPanel({
  entityLabel,
  entityName,
  account,
  canCreateUser,
  canOpenAccount = true,
  isArchived = false,
  description,
  onOpenAccount,
  onCreateAccount,
}: PortalAccountTabPanelProps) {
  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Portal account
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Sign-in credentials and access link for this {entityLabel}.
          </p>
        </div>
        <span
          className={`text-xs font-medium ${
            account
              ? 'text-[#1B6E1B] dark:text-[#4ade80]'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {account ? account.status : 'Not linked'}
        </span>
      </div>

      <div className="p-6">
        {account ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#228B22] dark:text-[#4ade80] shrink-0" />
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Portal account linked
                  </h4>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {account.fullName} can sign in to the portal using the account details below.
                </p>
              </div>
              {canOpenAccount && (
                <button
                  type="button"
                  onClick={() => onOpenAccount(account.id)}
                  className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open user profile</span>
                </button>
              )}
            </div>

            <dl className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
              <div className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Account name</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {account.fullName}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Sign-in email</dt>
                <dd className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {account.email}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">User code</dt>
                <dd className="mt-1 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 truncate">
                  {account.userCode || '—'}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-500 dark:text-slate-400">Account status</dt>
                <dd
                  className={`mt-1 text-sm font-medium ${
                    account.status === 'ACTIVE'
                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                      : account.status === 'SUSPENDED'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {account.status}
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                No user account linked yet
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {description ??
                  `Create a sign-in account for ${entityName} so they can access portal features. Their profile details and assigned school will be pre-filled automatically.`}
              </p>
              {isArchived && (
                <p className="text-xs text-amber-700 dark:text-amber-400 pt-1">
                  Reactivate this {entityLabel} record before creating a portal account.
                </p>
              )}
            </div>
            {canCreateUser && !isArchived && (
              <button
                type="button"
                onClick={onCreateAccount}
                className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create user account</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
