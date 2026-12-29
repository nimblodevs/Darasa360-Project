import { apiFetch, apiFetchBlob, downloadBlob } from '../../lib/api.ts';
import type {
  AdminParentLinkItem,
  AnnouncementCategory,
  ParentAnnouncementItem,
  ParentAttendancePayload,
  ParentAuthorizedPickup,
  ParentChildOverviewPayload,
  ParentChildSummary,
  ParentDashboardPayload,
  ParentLanguage,
  ParentLeaveRequestRecord,
  ParentLeaveStatus,
  ParentLeaveType,
  ParentLinkStatus,
  ParentNotificationItem,
  ParentNotificationPreferences,
  ParentPendingClaimSummary,
  ParentProfileSummary,
  ParentRelationship,
  ParentReportCard,
} from '@shared/types.ts';

export function formatMoney(currency: string, value: number | null | undefined): string {
  const num = Number(value ?? 0);
  return `${currency} ${num.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatLeaveTypeLabel(type: ParentLeaveType): string {
  switch (type) {
    case 'sick_leave':
      return 'Sick Note / Medical';
    case 'family_event':
      return 'Family Event';
    case 'early_pickup':
      return 'Early Pickup';
    default:
      return 'Other Leave';
  }
}

export function formatAnnouncementCategory(cat: AnnouncementCategory): string {
  switch (cat) {
    case 'urgent':
      return 'Urgent';
    case 'trip_consent':
      return 'Trip Consent';
    case 'fee_notice':
      return 'Fee Notice';
    case 'academic':
      return 'Academic';
    default:
      return 'General Circular';
  }
}

export function getParentBadgeTone(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'approved' || s === 'acknowledged' || s === 'present' || s === 'sent') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (s === 'pending' || s === 'pending_verification' || s === 'late' || s === 'excused' || s === 'deferred_quiet_hours') {
    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
  }
  if (s === 'revoked' || s === 'rejected' || s === 'absent') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

// ---- Parent Portal APIs ----

export async function fetchParentDashboard(): Promise<ParentDashboardPayload> {
  return apiFetch<ParentDashboardPayload>('/v1/parent/dashboard');
}

export async function fetchParentChildren(): Promise<{
  children: ParentChildSummary[];
  pendingClaims: ParentPendingClaimSummary[];
}> {
  return apiFetch('/v1/parent/children');
}

export async function claimParentChild(payload: {
  admissionNumber: string;
  phone?: string;
  relationship: ParentRelationship;
}): Promise<{ link: unknown; autoVerified: boolean; message: string }> {
  return apiFetch('/v1/parent/claim-child', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchParentProfile(): Promise<{ profile: ParentProfileSummary }> {
  return apiFetch('/v1/parent/profile');
}

export async function updateParentProfile(payload: {
  preferredLanguage?: ParentLanguage;
  nationalId?: string | null;
  notificationPreferences?: Partial<ParentNotificationPreferences>;
}): Promise<{ profile: ParentProfileSummary }> {
  return apiFetch('/v1/parent/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchChildOverview(studentId: string): Promise<ParentChildOverviewPayload> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/overview`);
}

export async function fetchChildAttendance(
  studentId: string,
  month?: string
): Promise<ParentAttendancePayload> {
  const qs = month ? `?month=${encodeURIComponent(month)}` : '';
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/attendance${qs}`);
}

export async function fetchChildReportCards(
  studentId: string
): Promise<{ reportCards: ParentReportCard[] }> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/report-cards`);
}

export async function downloadReportCardPdf(
  studentId: string,
  reportCardId: string,
  fallbackFilename: string
): Promise<void> {
  const { blob, filename } = await apiFetchBlob(
    `/v1/parent/children/${encodeURIComponent(studentId)}/report-cards/${encodeURIComponent(reportCardId)}/pdf`
  );
  downloadBlob(blob, filename ?? fallbackFilename);
}

export async function fetchChildLeaveRequests(
  studentId: string
): Promise<{ leaveRequests: ParentLeaveRequestRecord[] }> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/leave-requests`);
}

export async function submitChildLeaveRequest(
  studentId: string,
  payload: {
    leaveType: ParentLeaveType;
    startDate: string;
    endDate: string;
    reason: string;
    attachmentUrl?: string | null;
  }
): Promise<{ leaveRequest: ParentLeaveRequestRecord; alertsDispatched: number }> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/leave-requests`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchChildAuthorizedPickups(
  studentId: string
): Promise<{ pickups: ParentAuthorizedPickup[] }> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/authorized-pickups`);
}

export async function createChildAuthorizedPickup(
  studentId: string,
  payload: {
    fullName: string;
    relationship: string;
    phone: string;
    nationalId?: string | null;
    validUntil?: string | null;
  }
): Promise<{ pickup: ParentAuthorizedPickup }> {
  return apiFetch(`/v1/parent/children/${encodeURIComponent(studentId)}/authorized-pickups`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateChildAuthorizedPickup(
  studentId: string,
  pickupId: string,
  payload: {
    fullName?: string;
    relationship?: string;
    phone?: string;
    nationalId?: string | null;
    validUntil?: string | null;
    isActive?: boolean;
  }
): Promise<{ pickup: ParentAuthorizedPickup }> {
  return apiFetch(
    `/v1/parent/children/${encodeURIComponent(studentId)}/authorized-pickups/${encodeURIComponent(pickupId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchParentAnnouncements(): Promise<{
  announcements: ParentAnnouncementItem[];
}> {
  return apiFetch('/v1/parent/announcements');
}

export async function acknowledgeParentAnnouncement(
  announcementId: string,
  payload: {
    studentId: string;
    consentGranted?: boolean | null;
    signedByName: string;
  }
): Promise<{ acknowledgment: unknown }> {
  return apiFetch(`/v1/parent/announcements/${encodeURIComponent(announcementId)}/acknowledge`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchParentNotifications(): Promise<{
  notifications: ParentNotificationItem[];
}> {
  return apiFetch('/v1/parent/notifications');
}

// ---- Staff / Admin / Gate Security APIs ----

export async function fetchAdminParentLinks(query?: {
  status?: ParentLinkStatus;
  search?: string;
}): Promise<{ links: AdminParentLinkItem[] }> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.search) params.set('search', query.search);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/v1/admin/parents/links${qs}`);
}

export async function adminCreateParentLink(payload: {
  studentId: string;
  phone: string;
  fullName: string;
  email?: string | null;
  nationalId?: string | null;
  preferredLanguage?: ParentLanguage;
  relationship: ParentRelationship;
  isPrimaryContact: boolean;
  canViewAcademics: boolean;
  canViewFinance: boolean;
  isAuthorizedPickup: boolean;
  status?: ParentLinkStatus;
}): Promise<{ reusedExistingAccount: boolean }> {
  return apiFetch('/v1/admin/parents/link', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminUpdateParentLink(
  linkId: string,
  payload: {
    relationship?: ParentRelationship;
    isPrimaryContact?: boolean;
    canViewAcademics?: boolean;
    canViewFinance?: boolean;
    isAuthorizedPickup?: boolean;
    status?: ParentLinkStatus;
  }
): Promise<unknown> {
  return apiFetch(`/v1/admin/parents/links/${encodeURIComponent(linkId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function runAdminWeeklyDigest(forceIgnoreQuietHours: boolean): Promise<{
  processedCount: number;
  sentCount: number;
  deferredCount: number;
  skippedCount: number;
}> {
  return apiFetch('/v1/admin/parent-digest/run', {
    method: 'POST',
    body: JSON.stringify({ forceIgnoreQuietHours }),
  });
}

export async function fetchStaffLeaveRequests(query?: {
  status?: ParentLeaveStatus;
  campusId?: string;
}): Promise<{ leaveRequests: ParentLeaveRequestRecord[] }> {
  const params = new URLSearchParams();
  if (query?.status) params.set('status', query.status);
  if (query?.campusId) params.set('campusId', query.campusId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/v1/leave-requests${qs}`);
}

export async function acknowledgeStaffLeaveRequest(
  leaveId: string,
  payload: {
    status: 'acknowledged' | 'approved' | 'rejected';
    reviewNotes?: string | null;
    markAttendanceExcused?: boolean;
  }
): Promise<{ leaveRequest: ParentLeaveRequestRecord; excusedDaysCount: number }> {
  return apiFetch(`/v1/leave-requests/${encodeURIComponent(leaveId)}/acknowledge`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchGateStudentPickups(studentId: string): Promise<{
  student: {
    id: string;
    fullName: string;
    admissionNumber: string;
    gradeLevel: string;
    stream: string | null;
    campusId: string;
    campusName: string;
  };
  authorizedGuardians: Array<{
    source: 'guardian_link';
    id: string;
    fullName: string;
    relationship: string;
    phone: string | null;
    isPrimaryContact: boolean;
  }>;
  delegatedPickups: Array<{
    source: 'authorized_pickup';
    id: string;
    fullName: string;
    relationship: string;
    phone: string;
    nationalIdLast4: string | null;
    validUntil: string | null;
  }>;
}> {
  return apiFetch(`/v1/campus/students/${encodeURIComponent(studentId)}/authorized-pickups`);
}

export interface AdminAnnouncementSummary {
  id: string;
  campusId: string | null;
  targetGradeId: string | null;
  campusName: string;
  targetGradeName: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  requiresAcknowledgment: boolean;
  consentDeadline: string | null;
  publishedAt: string;
  acknowledgmentCount: number;
  consentGrantedCount: number;
  consentDeclinedCount: number;
}

export interface AdminAnnouncementTrackerPayload {
  announcement: AdminAnnouncementSummary;
  totals: {
    targetedStudents: number;
    acknowledgedStudents: number;
    pendingStudents: number;
    consentGranted: number;
    consentDeclined: number;
  };
  acknowledgments: Array<{
    id: string;
    studentId: string;
    studentName: string;
    admissionNumber: string;
    parentName: string;
    consentGranted: boolean | null;
    signedByName: string;
    acknowledgedAt: string;
  }>;
  missingStudents: Array<{
    studentId: string;
    studentName: string;
    admissionNumber: string;
    gradeLevel: string;
  }>;
}

export async function fetchAdminAnnouncements(): Promise<{
  announcements: AdminAnnouncementSummary[];
}> {
  return apiFetch('/v1/admin/announcements');
}

export async function createAdminAnnouncement(payload: {
  campusId?: string | null;
  targetGradeId?: string | null;
  title: string;
  body: string;
  category: AnnouncementCategory;
  requiresAcknowledgment: boolean;
  consentDeadline?: string | null;
}): Promise<{ announcement: unknown }> {
  return apiFetch('/v1/admin/announcements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchAnnouncementAcknowledgments(
  announcementId: string
): Promise<AdminAnnouncementTrackerPayload> {
  return apiFetch(`/v1/admin/announcements/${encodeURIComponent(announcementId)}/acknowledgments`);
}
