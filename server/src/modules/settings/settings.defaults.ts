import { DEFAULT_CONTACT_VERIFICATION_POLICY } from '../../common/constants/contact-verification.ts';
import type {
  CampusSettings,
  ComplianceSettings,
  FinanceSettings,
  OrganizationSettings,
  PlatformSettings,
  SchoolSettings,
  UserPreferences,
} from './settings.types.ts';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  timezone: 'Africa/Nairobi',
  dateFormat: 'DD/MM/YYYY',
  tableDensity: 'comfortable',
  emailDigest: true,
  securityAlerts: true,
  assignmentAlerts: true,
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: 'Darasa360°',
  supportEmail: 'support@darasa360.ac.ke',
  userPrefix: 'USR-',
  allowSelfRegistration: true,
  requireEmailVerification: true,
  requireSchoolEmailVerification: DEFAULT_CONTACT_VERIFICATION_POLICY.requireSchoolEmailVerification,
  requireSchoolPhoneVerification: DEFAULT_CONTACT_VERIFICATION_POLICY.requireSchoolPhoneVerification,
  defaultMaxSchoolsPerOrganization: 25,
  defaultMaxCampusesPerSchool: 15,
  exportTimezone: 'Africa/Nairobi',
  maintenanceMode: false,
  maintenanceMessage: '',
};

export const DEFAULT_ORGANIZATION_SETTINGS: OrganizationSettings = {
  timezone: 'Africa/Nairobi',
  currency: 'KES',
  calendarSystem: 'CBC_3_TERM',
  requireAdminTwoFactor: false,
  sessionTimeoutMinutes: 480,
  defaultExportFormat: 'both',
  includeExportMetadata: true,
};

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  admissionPrefix: 'ADM-',
  staffPrefix: 'STF-',
  passingScorePercent: 50,
  gradingScale: 'CBC_RUBRICS',
  attendanceCutoffTime: '08:15',
  notifyGuardiansOnAbsence: true,
  notifyGuardiansOnFees: true,
};

export const DEFAULT_CAMPUS_SETTINGS: CampusSettings = {
  openingTime: '07:30',
  closingTime: '16:30',
  defaultClassCapacity: 35,
  gateCheckInEnabled: true,
  lateGraceMinutes: 15,
  deskEmail: '',
  deskPhone: '',
};

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  currency: 'KES',
  receiptPrefix: 'RCP-',
  lateFeeGraceDays: 14,
  mpesaEnabled: true,
  bankTransferEnabled: true,
  cashEnabled: false,
  cardEnabled: false,
  autoSendReceipts: true,
};

export const DEFAULT_COMPLIANCE_SETTINGS: ComplianceSettings = {
  auditRetentionDays: 365,
  watermarkExports: true,
  requireChangeReason: true,
  alertOnSensitiveAction: true,
};
