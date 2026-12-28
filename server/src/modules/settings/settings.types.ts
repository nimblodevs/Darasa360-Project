import type { OperatingModel } from '../../common/types/domain.ts';

// Settings (Role- & Scope-Aware)

export type SettingsDateFormat = 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY';

export type SettingsTableDensity = 'comfortable' | 'compact';

export type SettingsCurrency = 'KES' | 'UGX' | 'TZS' | 'USD';

export type SettingsCalendarSystem = 'CBC_3_TERM' | '8_4_4_3_TERM' | 'IGCSE' | 'IB';

export type SettingsGradingScale = 'CBC_RUBRICS' | 'KCSE_A_E' | 'PERCENTAGE';

export type SettingsExportFormat = 'xlsx' | 'csv' | 'both';

export interface UserPreferences {
  timezone: string;
  dateFormat: SettingsDateFormat;
  tableDensity: SettingsTableDensity;
  emailDigest: boolean;
  securityAlerts: boolean;
  assignmentAlerts: boolean;
  updatedAt?: string;
}

export interface PlatformSettings {
  platformName: string;
  supportEmail: string;
  userPrefix: string;
  allowSelfRegistration: boolean;
  requireEmailVerification: boolean;
  requireSchoolEmailVerification: boolean;
  requireSchoolPhoneVerification: boolean;
  defaultMaxSchoolsPerOrganization: number;
  defaultMaxCampusesPerSchool: number;
  exportTimezone: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  updatedAt?: string;
}

export interface OrganizationSettings {
  timezone: string;
  currency: SettingsCurrency;
  calendarSystem: SettingsCalendarSystem;
  requireAdminTwoFactor: boolean;
  sessionTimeoutMinutes: number;
  defaultExportFormat: SettingsExportFormat;
  includeExportMetadata: boolean;
  updatedAt?: string;
}

export interface SchoolSettings {
  admissionPrefix: string;
  staffPrefix: string;
  passingScorePercent: number;
  gradingScale: SettingsGradingScale;
  attendanceCutoffTime: string;
  notifyGuardiansOnAbsence: boolean;
  notifyGuardiansOnFees: boolean;
  updatedAt?: string;
}

export interface CampusSettings {
  openingTime: string;
  closingTime: string;
  defaultClassCapacity: number;
  gateCheckInEnabled: boolean;
  lateGraceMinutes: number;
  deskEmail: string;
  deskPhone: string;
  updatedAt?: string;
}

export interface FinanceSettings {
  currency: SettingsCurrency;
  receiptPrefix: string;
  lateFeeGraceDays: number;
  mpesaEnabled: boolean;
  bankTransferEnabled: boolean;
  cashEnabled: boolean;
  cardEnabled: boolean;
  autoSendReceipts: boolean;
  updatedAt?: string;
}

export interface ComplianceSettings {
  auditRetentionDays: number;
  watermarkExports: boolean;
  requireChangeReason: boolean;
  alertOnSensitiveAction: boolean;
  updatedAt?: string;
}

export interface SettingsCapabilities {
  canViewPlatform: boolean;
  canEditPlatform: boolean;
  canViewOrganization: boolean;
  canEditOrganization: boolean;
  canViewSchool: boolean;
  canEditSchool: boolean;
  canViewCampus: boolean;
  canEditCampus: boolean;
  canViewFinance: boolean;
  canEditFinance: boolean;
  canViewCompliance: boolean;
  canEditCompliance: boolean;
}

export interface ScopedSettingsResponse {
  roleKey: string | null;
  context: {
    organizationId: string | null;
    organizationName: string | null;
    schoolId: string | null;
    schoolName: string | null;
    schoolCode?: string | null;
    schoolOperatingModel?: OperatingModel | null;
    campusId: string | null;
    campusName: string | null;
    campusCode?: string | null;
    campusCodes?: string[];
  };
  capabilities: SettingsCapabilities;
  preferences: UserPreferences;
  platform: PlatformSettings | null;
  organization: OrganizationSettings | null;
  school: SchoolSettings | null;
  campus: CampusSettings | null;
  finance: FinanceSettings | null;
  compliance: ComplianceSettings | null;
}
