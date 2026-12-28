export type DomainEventName =
  | 'UserRegistered'
  | 'UserLoggedIn'
  | 'RefreshTokenReused'
  | 'TwoFactorEnabled'
  | 'TwoFactorDisabled'
  | 'OrganizationCreated'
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
  | 'TeacherAssigned'
  | 'ApplicantCreated';

export interface DomainEvent<TPayload = Record<string, unknown>> {
  name: DomainEventName;
  occurredAt: string;
  requestId: string;
  actorUserId: string | null;
  organizationId: string | null;
  schoolId: string | null;
  campusId: string | null;
  payload: TPayload;
}
