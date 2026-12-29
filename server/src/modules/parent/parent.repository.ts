import type { DarasaDatabase } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import { normalizePhoneCanonical } from '../../common/utils/uniqueness.ts';
import type {
  AnnouncementAcknowledgmentRecord,
  AnnouncementRecord,
  AuthorizedPickupRecord,
  ParentLeaveRequestRecord,
  ParentNotificationLogRecord,
  ParentProfileRecord,
  ParentStudentLinkRecord,
  ReportCardRecord,
  StudentAttendanceRecord,
} from './parent.types.ts';

export class ParentRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public findSchoolById(schoolId: string) {
    return (
      this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null) ?? null
    );
  }

  public findStudentInSchool(schoolId: string, studentId: string) {
    return (
      this.db.tables.students.find(
        (s) => s.id === studentId && s.schoolId === schoolId && s.deletedAt === null
      ) ?? null
    );
  }

  public findStudentByAdmissionNumber(schoolId: string, admissionNumber: string) {
    const target = admissionNumber.trim().toUpperCase();
    return (
      this.db.tables.students.find(
        (s) =>
          s.schoolId === schoolId &&
          s.deletedAt === null &&
          s.admissionNumber.trim().toUpperCase() === target
      ) ?? null
    );
  }

  public findUserById(userId: string) {
    return this.db.tables.users.find((u) => u.id === userId && u.deletedAt === null) ?? null;
  }

  public findParentUserByNormalizedPhone(
    schoolId: string,
    normalizedPhone: string
  ): { userId: string; fullName: string; email: string } | null {
    const target = normalizePhoneCanonical(normalizedPhone);
    if (!target) return null;

    // 1) Look up guardians in this school with matching phone and a userId
    const matchingGuardian = this.db.tables.guardians.find(
      (g) =>
        g.schoolId === schoolId &&
        g.deletedAt === null &&
        Boolean(g.userId) &&
        normalizePhoneCanonical(g.phone) === target
    );
    if (matchingGuardian?.userId) {
      const user = this.findUserById(matchingGuardian.userId);
      if (user) {
        return { userId: user.id, fullName: user.fullName, email: user.email };
      }
    }

    // 2) Also check users via synthetic or stored phone in userCode / guardians across org
    const anyGuardianWithPhone = this.db.tables.guardians.find(
      (g) =>
        g.deletedAt === null &&
        Boolean(g.userId) &&
        normalizePhoneCanonical(g.phone) === target
    );
    if (anyGuardianWithPhone?.userId) {
      const user = this.findUserById(anyGuardianWithPhone.userId);
      if (user) {
        return { userId: user.id, fullName: user.fullName, email: user.email };
      }
    }

    // 3) Check users whose email matches synthetic phone identity (`254...@parent.darasa360.local`)
    const syntheticEmail = `${target}@parent.darasa360.local`.toLowerCase();
    const userBySynthetic = this.db.tables.users.find(
      (u) => u.deletedAt === null && u.email.toLowerCase() === syntheticEmail
    );
    if (userBySynthetic) {
      return {
        userId: userBySynthetic.id,
        fullName: userBySynthetic.fullName,
        email: userBySynthetic.email,
      };
    }

    return null;
  }

  public getParentProfile(schoolId: string, userId: string): ParentProfileRecord | null {
    return (
      this.db.tables.parentProfiles.find(
        (p) => p.schoolId === schoolId && p.userId === userId
      ) ?? null
    );
  }

  public upsertParentProfile(row: ParentProfileRecord): ParentProfileRecord {
    return this.db.upsertParentProfile(row);
  }

  public listParentLinksForParent(schoolId: string, parentUserId: string): ParentStudentLinkRecord[] {
    return this.db.tables.parentStudentLinks.filter(
      (l) => l.schoolId === schoolId && l.parentUserId === parentUserId
    );
  }

  public listActiveLinksForParent(schoolId: string, parentUserId: string): ParentStudentLinkRecord[] {
    return this.db.tables.parentStudentLinks.filter(
      (l) => l.schoolId === schoolId && l.parentUserId === parentUserId && l.status === 'active'
    );
  }

  public listLinksForSchool(schoolId: string): ParentStudentLinkRecord[] {
    return this.db.tables.parentStudentLinks.filter((l) => l.schoolId === schoolId);
  }

  public findLinkById(schoolId: string, linkId: string): ParentStudentLinkRecord | null {
    return (
      this.db.tables.parentStudentLinks.find(
        (l) => l.id === linkId && l.schoolId === schoolId
      ) ?? null
    );
  }

  public findLinkByPair(
    schoolId: string,
    parentUserId: string,
    studentId: string
  ): ParentStudentLinkRecord | null {
    return (
      this.db.tables.parentStudentLinks.find(
        (l) =>
          l.schoolId === schoolId &&
          l.parentUserId === parentUserId &&
          l.studentId === studentId
      ) ?? null
    );
  }

  public insertLink(row: ParentStudentLinkRecord): ParentStudentLinkRecord {
    return this.db.insertParentStudentLink(row);
  }

  public updateLink(
    linkId: string,
    schoolId: string,
    patch: Partial<ParentStudentLinkRecord>
  ): ParentStudentLinkRecord | null {
    return this.db.updateParentStudentLink(linkId, schoolId, patch);
  }

  public ensureLegacyGuardianSync(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
    userId: string;
    fullName: string;
    phone: string;
    email?: string | null;
    relationship: 'mother' | 'father' | 'guardian' | 'sponsor';
    isPrimary: boolean;
  }): void {
    const legacyRel =
      input.relationship === 'mother'
        ? ('MOTHER' as const)
        : input.relationship === 'father'
          ? ('FATHER' as const)
          : input.relationship === 'sponsor'
            ? ('OTHER' as const)
            : ('GUARDIAN' as const);
    const now = new Date().toISOString();
    let guardian =
      this.db.tables.guardians.find(
        (g) =>
          g.schoolId === input.schoolId &&
          g.deletedAt === null &&
          (g.userId === input.userId ||
            normalizePhoneCanonical(g.phone) === normalizePhoneCanonical(input.phone))
      ) ?? null;

    if (!guardian) {
      guardian = this.db.insertGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        userId: input.userId,
        fullName: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        occupation: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    } else if (!guardian.userId) {
      this.db.updateGuardian(guardian.id, { userId: input.userId });
    }

    const existsSg = this.db.tables.studentGuardians.some(
      (sg) =>
        sg.schoolId === input.schoolId &&
        sg.studentId === input.studentId &&
        sg.guardianId === guardian.id &&
        sg.deletedAt === null
    );
    if (!existsSg) {
      this.db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: input.studentId,
        guardianId: guardian.id,
        relationship: legacyRel,
        isPrimary: input.isPrimary,
        isEmergencyContact: true,
        createdAt: now,
        deletedAt: null,
      });
    }
  }

  public listAttendanceForStudent(
    schoolId: string,
    studentId: string,
    monthPrefix?: string
  ): StudentAttendanceRecord[] {
    return this.db.tables.studentAttendance
      .filter(
        (a) =>
          a.schoolId === schoolId &&
          a.studentId === studentId &&
          (!monthPrefix || a.attendanceDate.startsWith(monthPrefix))
      )
      .sort((a, b) => a.attendanceDate.localeCompare(b.attendanceDate));
  }

  public upsertAttendance(row: StudentAttendanceRecord): StudentAttendanceRecord {
    return this.db.upsertStudentAttendance(row);
  }

  public listReportCardsForStudent(schoolId: string, studentId: string): ReportCardRecord[] {
    return this.db.tables.reportCards
      .filter((r) => r.schoolId === schoolId && r.studentId === studentId)
      .sort((a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt));
  }

  public findReportCard(
    schoolId: string,
    studentId: string,
    reportCardId: string
  ): ReportCardRecord | null {
    return (
      this.db.tables.reportCards.find(
        (r) => r.id === reportCardId && r.schoolId === schoolId && r.studentId === studentId
      ) ?? null
    );
  }

  public listLeaveRequests(schoolId: string): ParentLeaveRequestRecord[] {
    return this.db.tables.parentLeaveRequests
      .filter((l) => l.schoolId === schoolId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public findLeaveRequestById(
    schoolId: string,
    leaveId: string
  ): ParentLeaveRequestRecord | null {
    return (
      this.db.tables.parentLeaveRequests.find(
        (l) => l.id === leaveId && l.schoolId === schoolId
      ) ?? null
    );
  }

  public insertLeaveRequest(row: ParentLeaveRequestRecord): ParentLeaveRequestRecord {
    return this.db.insertParentLeaveRequest(row);
  }

  public updateLeaveRequest(
    leaveId: string,
    schoolId: string,
    patch: Partial<ParentLeaveRequestRecord>
  ): ParentLeaveRequestRecord | null {
    return this.db.updateParentLeaveRequest(leaveId, schoolId, patch);
  }

  public listAuthorizedPickups(
    schoolId: string,
    studentId: string,
    activeOnly = false
  ): AuthorizedPickupRecord[] {
    return this.db.tables.authorizedPickups
      .filter(
        (p) =>
          p.schoolId === schoolId &&
          p.studentId === studentId &&
          (!activeOnly || p.isActive)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public findAuthorizedPickup(
    schoolId: string,
    studentId: string,
    pickupId: string
  ): AuthorizedPickupRecord | null {
    return (
      this.db.tables.authorizedPickups.find(
        (p) => p.id === pickupId && p.schoolId === schoolId && p.studentId === studentId
      ) ?? null
    );
  }

  public insertAuthorizedPickup(row: AuthorizedPickupRecord): AuthorizedPickupRecord {
    return this.db.insertAuthorizedPickup(row);
  }

  public updateAuthorizedPickup(
    pickupId: string,
    schoolId: string,
    patch: Partial<AuthorizedPickupRecord>
  ): AuthorizedPickupRecord | null {
    return this.db.updateAuthorizedPickup(pickupId, schoolId, patch);
  }

  public listAnnouncementsForSchool(schoolId: string): AnnouncementRecord[] {
    return this.db.tables.announcements
      .filter((a) => a.schoolId === schoolId)
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }

  public findAnnouncementById(schoolId: string, announcementId: string): AnnouncementRecord | null {
    return (
      this.db.tables.announcements.find(
        (a) => a.id === announcementId && a.schoolId === schoolId
      ) ?? null
    );
  }

  public insertAnnouncement(row: AnnouncementRecord): AnnouncementRecord {
    return this.db.insertAnnouncement(row);
  }

  public listAcknowledgmentsForAnnouncement(
    schoolId: string,
    announcementId: string
  ): AnnouncementAcknowledgmentRecord[] {
    return this.db.tables.announcementAcknowledgments.filter(
      (ack) => ack.schoolId === schoolId && ack.announcementId === announcementId
    );
  }

  public listAcknowledgmentsForParent(
    schoolId: string,
    parentUserId: string
  ): AnnouncementAcknowledgmentRecord[] {
    return this.db.tables.announcementAcknowledgments.filter(
      (ack) => ack.schoolId === schoolId && ack.parentUserId === parentUserId
    );
  }

  public upsertAnnouncementAcknowledgment(
    row: AnnouncementAcknowledgmentRecord
  ): AnnouncementAcknowledgmentRecord {
    return this.db.upsertAnnouncementAcknowledgment(row);
  }

  public insertNotificationLog(row: ParentNotificationLogRecord): ParentNotificationLogRecord {
    return this.db.insertParentNotificationLog(row);
  }

  public listNotificationLogsForRecipient(
    schoolId: string,
    recipientUserId: string
  ): ParentNotificationLogRecord[] {
    return this.db.tables.parentNotificationLogs
      .filter((n) => n.schoolId === schoolId && n.recipientUserId === recipientUserId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
