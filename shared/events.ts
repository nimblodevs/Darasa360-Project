export type DomainEventName =
  | 'UserRegistered'
  | 'UserLoggedIn'
  | 'RefreshTokenReused'
  | 'TwoFactorEnabled'
  | 'TwoFactorDisabled'
  | 'TenantCreated'
  | 'SchoolCreated'
  | 'CampusCreated'
  | 'CampusDeactivated'
  | 'MembershipCreated'
  | 'RoleAssigned'
  | 'RoleRemoved'
  | 'RoleCreated'
  | 'RoleUpdated'
  | 'RoleDeleted'
  | 'RolePermissionsUpdated'
  | 'ContextSwitched'
  | 'StudentEnrolled'
  | 'StudentUpdated'
  | 'StudentDeleted'
  | 'GuardianLinked'
  | 'GuardianUnlinked'
  | 'AcademicYearCreated'
  | 'AcademicYearActivated'
  | 'TermCreated'
  | 'TermActivated'
  | 'CurriculumConfigured'
  | 'GradeLevelCreated'
  | 'ClassCreated'
  | 'SubjectCreated'
  | 'StudentPlaced'
  | 'StaffCreated'
  | 'TeacherAssigned';

export interface DomainEvent<TPayload = Record<string, unknown>> {
  name: DomainEventName;
  occurredAt: string;
  correlationId: string;
  actorUserId: string | null;
  tenantId: string | null;
  schoolId: string | null;
  campusId: string | null;
  payload: TPayload;
}
