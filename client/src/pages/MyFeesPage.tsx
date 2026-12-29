import React from 'react';
import { Receipt } from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { FamilyFeesPanel } from '../components/finance/FamilyFeesPanel.tsx';
import { useAuth } from '../lib/authContext.tsx';

export function MyFeesPage() {
  const { user, activeContext, activeRoleKey } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const effectiveRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? user?.roleKey ?? (isPlatformAdmin ? 'platform_admin' : 'user');
  const mode: 'parent' | 'student' = effectiveRoleKey === 'student' ? 'student' : 'parent';

  return (
    <AppShell
      title="My Fees & Receipts"
      breadcrumb="My Fees"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          title={mode === 'parent' ? 'Family Fees & Receipts' : 'My Fees & Receipts'}
          subtitle={
            mode === 'parent'
              ? 'View published fee schedules, download official receipts and statements, and manage M-Pesa Ratiba plans for your linked children.'
              : 'View your published fee schedule, current term balance, and download official PDF receipts and statements.'
          }
          icon={Receipt}
        />
        <FamilyFeesPanel mode={mode} />
      </div>
    </AppShell>
  );
}
