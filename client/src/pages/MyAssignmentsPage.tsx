import React from 'react';
import { BookOpenCheck } from 'lucide-react';
import { AppShell } from '../components/AppShell.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { FamilyAssignmentsPanel } from '../components/assignments/v2/FamilyAssignmentsPanel.tsx';
import { useAuth } from '../lib/authContext.tsx';

export function MyAssignmentsPage() {
  const { user, activeContext, activeRoleKey } = useAuth();
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);
  const effectiveRoleKey =
    activeRoleKey ?? activeContext?.roleKeys[0] ?? user?.roleKey ?? (isPlatformAdmin ? 'platform_admin' : 'user');
  const mode: 'parent' | 'student' = effectiveRoleKey === 'student' ? 'student' : 'parent';

  return (
    <AppShell title="My Assignments" breadcrumb="My Assignments">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <PageHeader
          icon={BookOpenCheck}
          title={mode === 'parent' ? 'Family Coursework & CBC Portfolio' : 'My Assignments & CBC Portfolio'}
          subtitle={
            mode === 'parent'
              ? 'Follow published homework, holiday work, teacher feedback, rubric ratings, and CBC portfolio evidence for your linked children.'
              : 'View your homework, submit digital work, track teacher feedback and rubrics, and browse your CBC portfolio.'
          }
        />
        <FamilyAssignmentsPanel mode={mode} />
      </div>
    </AppShell>
  );
}
