import React from 'react';
import { UsersPage } from './UsersPage.tsx';

export function UserDetailPage({ userId }: { userId: string }) {
  const mode = new URLSearchParams(window.location.search).get('mode') === 'edit' ? 'edit' : 'view';
  return <UsersPage initialUserId={userId} initialUserMode={mode} />;
}
