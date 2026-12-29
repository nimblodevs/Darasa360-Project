export type ParentPreferredLanguage = 'en' | 'sw';

export interface ParentNotificationPreferences {
  sms: boolean;
  push: boolean;
  email: boolean;
  quietHours: boolean;
}

export interface ParentProfileRecord {
  userId: string;
  schoolId: string;
  organizationId: string;
  nationalIdEncrypted: string | null;
  preferredLanguage: ParentPreferredLanguage;
  notificationPreferences: ParentNotificationPreferences;
  createdAt: string;
  updatedAt: string;
}

export type ParentRelationship = 'mother' | 'father' | 'guardian' | 'sponsor';
export type ParentLinkStatus = 'pending_verification' | 'active' | 'revoked';

export interface ParentStudentLinkRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  parentUserId: string;
  studentId: string;
  relationship: ParentRelationship;
  isPrimaryContact: boolean;
  canViewAcademics: boolean;
  canViewFinance: boolean;
  isAuthorizedPickup: boolean;
  status: ParentLinkStatus;
  linkedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface StudentAttendanceRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  classSectionId: string | null;
  attendanceDate: string; // YYYY-MM-DD
  status: AttendanceStatus;
  remarks: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReportCardSubjectResult {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  score: number | null;
  grade: string;
  cbcLevel?: string | null;
  teacherComment: string | null;
}

export interface ReportCardRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  academicYearId: string;
  academicTermId: string;
  termLabel: string;
  curriculumCode: string;
  overallGrade: string;
  overallScore: number | null;
  cbcCompetencySummary: string | null;
  classTeacherComment: string | null;
  principalComment: string | null;
  subjectResults: ReportCardSubjectResult[];
  examCycleId?: string | null;
  classSectionId?: string | null;
  verificationHash?: string | null;
  pdfFileKey?: string | null;
  templateVersionRendered?: number | null;
  templateVersion?: number | null;
  pageCount?: number | null;
  signatureId?: string | null;
  signatureSha256Hex?: string | null;
  signedByUserId?: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type LeaveRequestType = 'sick_leave' | 'family_event' | 'early_pickup' | 'other';
export type LeaveRequestStatus = 'pending' | 'acknowledged' | 'approved' | 'rejected';

export interface ParentLeaveRequestRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  parentUserId: string;
  leaveType: LeaveRequestType;
  startDate: string;
  endDate: string;
  reason: string;
  attachmentUrl: string | null;
  status: LeaveRequestStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizedPickupRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  registeredByParentId: string;
  fullName: string;
  relationship: string;
  phone: string;
  nationalIdEncrypted: string | null;
  nationalIdLast4: string | null;
  photoUrl: string | null;
  validUntil: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AnnouncementCategory =
  | 'general'
  | 'urgent'
  | 'trip_consent'
  | 'fee_notice'
  | 'academic';

export interface AnnouncementRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  targetGradeId: string | null;
  title: string;
  body: string;
  category: AnnouncementCategory;
  requiresAcknowledgment: boolean;
  consentDeadline: string | null;
  publishedBy: string;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementAcknowledgmentRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  announcementId: string;
  parentUserId: string;
  studentId: string;
  consentGranted: boolean | null;
  signedByName: string;
  acknowledgedAt: string;
}

export type ParentNotificationChannel = 'sms' | 'push' | 'email' | 'in_app';
export type ParentNotificationStatus = 'sent' | 'deferred_quiet_hours' | 'skipped';

export interface ParentNotificationLogRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  recipientUserId: string;
  notificationType: string;
  channel: ParentNotificationChannel;
  language: ParentPreferredLanguage;
  subject: string;
  body: string;
  status: ParentNotificationStatus;
  metadataJson: Record<string, unknown>;
  dedupeKey: string | null;
  createdAt: string;
}

export interface GuardianLinkCheckOptions {
  requireAcademics?: boolean;
  requireFinance?: boolean;
  requireAuthorizedPickup?: boolean;
  requirePrimary?: boolean;
}
