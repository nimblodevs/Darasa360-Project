import type { RecordStatus, ScopeLevel } from '../../common/types/domain.ts';

export interface MembershipSummary {
  id: string;
  organizationId: string;
  schoolId: string;
  userId: string;
  userEmail: string;
  userFullName: string;
  scope: 'SCHOOL' | 'CAMPUS';
  status: RecordStatus;
  campuses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  roles: Array<{ id: string; key: string; name: string; scopeDefault: ScopeLevel }>;
  createdAt: string;
}
