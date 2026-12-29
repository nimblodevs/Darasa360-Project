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
  | 'StudentStatusChanged'
  | 'GuardianLinked'
  | 'GuardianUnlinked'
  | 'AcademicYearCreated'
  | 'AcademicYearActivated'
  | 'AcademicYearRolledOver'
  | 'TermCreated'
  | 'TermActivated'
  | 'CurriculumConfigured'
  | 'GradeLevelCreated'
  | 'ClassCreated'
  | 'SubjectCreated'
  | 'StudentPlaced'
  | 'PlacementCreated'
  | 'PlacementConfirmed'
  | 'PlacementReassigned'
  | 'PlacementCancelled'
  | 'TermEnrollmentCreated'
  | 'TermEnrollmentStatusChanged'
  | 'CourseEnrollmentUpdated'
  | 'InvoiceIssued'
  | 'CreditNoteIssued'
  | 'PaymentRecorded'
  | 'StaffCreated'
  | 'TeacherAssigned'
  | 'ApplicantCreated'
  | 'student.enrolled_in_section'
  | 'student.transferred_section'
  | 'ParentStudentLinked'
  | 'ParentLinkUpdated'
  | 'ParentLeaveRequested'
  | 'ParentLeaveReviewed'
  | 'AuthorizedPickupRegistered'
  | 'AnnouncementPublished'
  | 'AnnouncementAcknowledged';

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
