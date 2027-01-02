import type { AuthzContext } from '../../common/types/authz-context.ts';
import { toMpesaPhone } from '../../common/utils/phone.ts';
import { normalizePhoneCanonical } from '../../common/utils/uniqueness.ts';
import type { ConfigService } from '../../config/config.service.ts';
import {
  encryptSecret,
  generateOpaqueToken,
  generateUuid,
  hashPassword,
} from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { FinanceInvoicingService } from '../finance/index.ts';
import type {
  AcknowledgeAnnouncementInput,
  AcknowledgeLeaveRequestInput,
  AdminLinkParentInput,
  ClaimChildInput,
  CreateAnnouncementInput,
  CreateAuthorizedPickupInput,
  CreateLeaveRequestInput,
  UpdateAuthorizedPickupInput,
  UpdateParentLinkInput,
  UpdateParentProfileInput,
} from './parent.schema.ts';
import {
  assertCampusAccess,
  requireSchoolContext,
  resolveParentActor,
  resolveStaffScope,
  verifyGuardianLink,
} from './parent.policy.ts';
import type { ParentPdfService } from './parent-pdf.service.ts';
import type { ParentRepository } from './parent.repository.ts';
import type {
  AnnouncementAcknowledgmentRecord,
  AnnouncementRecord,
  AuthorizedPickupRecord,
  ParentLeaveRequestRecord,
  ParentPreferredLanguage,
  ParentProfileRecord,
  ParentStudentLinkRecord,
  ReportCardRecord,
  StudentAttendanceRecord,
} from './parent.types.ts';
import { getNairobiClock, type ParentWorkerService } from './parent.worker.ts';

function normalizeKenyanPhone(raw: string): string {
  const parsed = toMpesaPhone(raw);
  if (!parsed) {
    throw new ApiError(
      400,
      'INVALID_KENYAN_PHONE',
      'Provide a valid Kenyan mobile number starting with 2547..., 2541..., 07..., or 01....'
    );
  }
  return parsed;
}

function enumerateDateRangeYmd(startDate: string, endDate: string, maxDays = 31): string[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [];
  }
  const days: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end && days.length < maxDays) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export class ParentService {
  constructor(
    private readonly repo: ParentRepository,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly worker: ParentWorkerService,
    private readonly pdf: ParentPdfService,
    private readonly financeInvoicing: FinanceInvoicingService
  ) {}

  private resolveStudentGradeId(schoolId: string, studentId: string, gradeLevelName: string): string | null {
    const db = this.repo.getDb();
    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === schoolId && y.isCurrent && y.deletedAt === null
    );
    const activePlacement = db.tables.placements.find(
      (p) =>
        p.schoolId === schoolId &&
        p.studentId === studentId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null &&
        (!currentYear || p.academicYearId === currentYear.id)
    );
    if (activePlacement?.gradeLevelId) return activePlacement.gradeLevelId;
    const matchedGrade = db.tables.gradeLevels.find(
      (g) =>
        g.schoolId === schoolId &&
        g.deletedAt === null &&
        g.name.trim().toLowerCase() === gradeLevelName.trim().toLowerCase()
    );
    return matchedGrade?.id ?? null;
  }

  private resolveStudentClassSectionId(schoolId: string, studentId: string): string | null {
    const db = this.repo.getDb();
    const currentYear = db.tables.academicYears.find(
      (y) => y.schoolId === schoolId && y.isCurrent && y.deletedAt === null
    );
    const activePlacement = db.tables.placements.find(
      (p) =>
        p.schoolId === schoolId &&
        p.studentId === studentId &&
        p.status === 'ASSIGNED' &&
        p.endedAt === null &&
        (!currentYear || p.academicYearId === currentYear.id)
    );
    if (activePlacement?.classId) return activePlacement.classId;
    const enrollment = db.tables.studentEnrollments.find(
      (e) =>
        e.schoolId === schoolId &&
        e.studentId === studentId &&
        e.status === 'ENROLLED' &&
        (!currentYear || e.academicYearId === currentYear.id)
    );
    return enrollment?.classId ?? null;
  }

  private ensureParentMembershipAndProfile(input: {
    organizationId: string;
    schoolId: string;
    userId: string;
    nationalId?: string | null;
    preferredLanguage?: ParentPreferredLanguage;
  }): ParentProfileRecord {
    const db = this.repo.getDb();
    const now = new Date().toISOString();

    let membership = db.tables.schoolMemberships.find(
      (m) =>
        m.schoolId === input.schoolId &&
        m.userId === input.userId &&
        m.deletedAt === null
    );
    if (!membership) {
      membership = db.insertSchoolMembership({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        userId: input.userId,
        scope: 'SCHOOL',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }
    const parentRole = db.tables.roles.find((r) => r.key === 'parent');
    if (
      parentRole &&
      !db.tables.membershipRoles.some(
        (mr) => mr.schoolMembershipId === membership.id && mr.roleId === parentRole.id
      )
    ) {
      db.insertMembershipRole({
        id: generateUuid(),
        schoolMembershipId: membership.id,
        roleId: parentRole.id,
        grantedBy: null,
        grantedAt: now,
      });
    }

    const existingProfile = this.repo.getParentProfile(input.schoolId, input.userId);
    const encKey = this.config.get().twoFactorEncryptionKey;
    const encryptedNationalId =
      input.nationalId !== undefined
        ? input.nationalId
          ? encryptSecret(input.nationalId, encKey)
          : null
        : existingProfile?.nationalIdEncrypted ?? null;

    return this.repo.upsertParentProfile({
      userId: input.userId,
      schoolId: input.schoolId,
      organizationId: input.organizationId,
      nationalIdEncrypted: encryptedNationalId,
      preferredLanguage: input.preferredLanguage ?? existingProfile?.preferredLanguage ?? 'en',
      notificationPreferences: existingProfile?.notificationPreferences ?? {
        sms: true,
        push: true,
        email: false,
        quietHours: true,
      },
      createdAt: existingProfile?.createdAt ?? now,
      updatedAt: now,
    });
  }

  private getEffectiveActiveLinksForParent(
    schoolId: string,
    parentUserId: string
  ): ParentStudentLinkRecord[] {
    const db = this.repo.getDb();
    const explicitLinks = this.repo.listParentLinksForParent(schoolId, parentUserId);
    const explicitStudentIds = new Set(explicitLinks.map((l) => l.studentId));
    const activeLinks = explicitLinks.filter((l) => l.status === 'active');

    // Merge un-migrated legacy guardian links unless explicitly revoked/pending in parent_student_links
    const guardianIds = new Set(
      db.tables.guardians
        .filter((g) => g.schoolId === schoolId && g.deletedAt === null && g.userId === parentUserId)
        .map((g) => g.id)
    );
    if (guardianIds.size > 0) {
      for (const sg of db.tables.studentGuardians) {
        if (
          sg.schoolId === schoolId &&
          sg.deletedAt === null &&
          guardianIds.has(sg.guardianId) &&
          !explicitStudentIds.has(sg.studentId)
        ) {
          explicitStudentIds.add(sg.studentId);
          activeLinks.push({
            id: sg.id,
            organizationId: sg.organizationId,
            schoolId: sg.schoolId,
            parentUserId,
            studentId: sg.studentId,
            relationship:
              sg.relationship === 'MOTHER'
                ? 'mother'
                : sg.relationship === 'FATHER'
                  ? 'father'
                  : 'guardian',
            isPrimaryContact: sg.isPrimary,
            canViewAcademics: true,
            canViewFinance: true,
            isAuthorizedPickup: true,
            status: 'active',
            linkedBy: null,
            verifiedAt: sg.createdAt,
            createdAt: sg.createdAt,
            updatedAt: sg.createdAt,
          });
        }
      }
    }

    return activeLinks;
  }

  // =========================================================================
  // PHASE 1: Guardian Profiles, Sibling-Aware Linking & RBAC Foundation
  // =========================================================================

  public adminLinkParent(
    ctx: AuthzContext,
    input: AdminLinkParentInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const student = this.repo.findStudentInSchool(scope.schoolId, input.studentId);
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }
    assertCampusAccess(scope, student.campusId);

    const normalizedPhone = normalizeKenyanPhone(input.phone);
    const db = this.repo.getDb();
    const now = new Date().toISOString();

    return db.transaction(() => {
      let existingUser = this.repo.findParentUserByNormalizedPhone(scope.schoolId, normalizedPhone);
      if (!existingUser && input.email) {
        const byEmail = db.tables.users.find(
          (u) => u.deletedAt === null && u.email.toLowerCase() === input.email!.toLowerCase()
        );
        if (byEmail) {
          existingUser = {
            userId: byEmail.id,
            fullName: byEmail.fullName,
            email: byEmail.email,
          };
        }
      }

      let parentUserId: string;
      let reusedExistingAccount = false;

      if (existingUser) {
        parentUserId = existingUser.userId;
        reusedExistingAccount = true;
      } else {
        const createdUser = db.insertUser({
          id: generateUuid(),
          email: input.email?.trim().toLowerCase() || `${normalizedPhone}@parent.darasa360.local`,
          passwordHash: hashPassword(generateOpaqueToken(16)),
          fullName: input.fullName.trim(),
          status: 'ACTIVE',
          isPlatformAdmin: false,
          emailVerified: true,
          emailVerifiedAt: now,
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
          twoFactorEnabled: false,
          twoFactorMethod: null,
          twoFactorSecretEncrypted: null,
          twoFactorEmailOtpHash: null,
          twoFactorEmailOtpExpiresAt: null,
          twoFactorRecoveryCodesHash: [],
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
        parentUserId = createdUser.id;
      }

      const profile = this.ensureParentMembershipAndProfile({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        userId: parentUserId,
        nationalId: input.nationalId ?? undefined,
        preferredLanguage: input.preferredLanguage,
      });

      const existingPair = this.repo.findLinkByPair(scope.schoolId, parentUserId, student.id);
      let link: ParentStudentLinkRecord;
      if (existingPair) {
        if (existingPair.status === 'active') {
          throw new ApiError(
            409,
            'PARENT_LINK_EXISTS',
            'This parent account is already actively linked to the selected student.'
          );
        }
        link = this.repo.updateLink(existingPair.id, scope.schoolId, {
          relationship: input.relationship,
          isPrimaryContact: input.isPrimaryContact,
          canViewAcademics: input.canViewAcademics,
          canViewFinance: input.canViewFinance,
          isAuthorizedPickup: input.isAuthorizedPickup,
          status: input.status,
          linkedBy: scope.userId,
          verifiedAt: input.status === 'active' ? now : null,
        })!;
      } else {
        link = this.repo.insertLink({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          parentUserId,
          studentId: student.id,
          relationship: input.relationship,
          isPrimaryContact: input.isPrimaryContact,
          canViewAcademics: input.canViewAcademics,
          canViewFinance: input.canViewFinance,
          isAuthorizedPickup: input.isAuthorizedPickup,
          status: input.status,
          linkedBy: scope.userId,
          verifiedAt: input.status === 'active' ? now : null,
          createdAt: now,
          updatedAt: now,
        });
      }

      this.repo.ensureLegacyGuardianSync({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        studentId: student.id,
        userId: parentUserId,
        fullName: input.fullName.trim(),
        phone: `+${normalizedPhone}`,
        email: input.email ?? null,
        relationship: input.relationship,
        isPrimary: input.isPrimaryContact,
      });

      this.audit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: student.campusId,
        actorUserId: scope.userId,
        action: 'parent.student_linked',
        entityType: 'parent_student_link',
        entityId: link.id,
        metadata: {
          parentUserId,
          studentId: student.id,
          reusedExistingAccount,
          normalizedPhone,
        },
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      this.events.emit({
        name: 'ParentStudentLinked',
        occurredAt: now,
        requestId: meta.requestId,
        actorUserId: scope.userId,
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: student.campusId,
        payload: {
          linkId: link.id,
          parentUserId,
          studentId: student.id,
          reusedExistingAccount,
        },
      });

      const parentUser = this.repo.findUserById(parentUserId);
      return {
        link,
        profile: {
          preferredLanguage: profile.preferredLanguage,
          notificationPreferences: profile.notificationPreferences,
          hasNationalId: Boolean(profile.nationalIdEncrypted),
        },
        parentUser: parentUser
          ? {
              id: parentUser.id,
              fullName: parentUser.fullName,
              email: parentUser.email,
              phone: `+${normalizedPhone}`,
            }
          : null,
        reusedExistingAccount,
      };
    });
  }

  public updateParentLink(
    ctx: AuthzContext,
    linkId: string,
    patch: UpdateParentLinkInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const existing = this.repo.findLinkById(scope.schoolId, linkId);
    if (!existing) {
      throw new ApiError(404, 'PARENT_LINK_NOT_FOUND', 'Parent-student link not found.');
    }
    const student = this.repo.findStudentInSchool(scope.schoolId, existing.studentId);
    if (student) {
      assertCampusAccess(scope, student.campusId);
    }

    const now = new Date().toISOString();
    const updated = this.repo.updateLink(linkId, scope.schoolId, {
      ...patch,
      ...(patch.status === 'active' && !existing.verifiedAt ? { verifiedAt: now } : {}),
    });
    if (!updated) {
      throw new ApiError(404, 'PARENT_LINK_NOT_FOUND', 'Parent-student link not found.');
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student?.campusId ?? null,
      actorUserId: scope.userId,
      action: 'parent.link_updated',
      entityType: 'parent_student_link',
      entityId: updated.id,
      metadata: { patch },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'ParentLinkUpdated',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: scope.userId,
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student?.campusId ?? null,
      payload: {
        linkId: updated.id,
        studentId: updated.studentId,
        status: updated.status,
      },
    });

    return { link: updated };
  }

  public listAdminParentLinks(
    ctx: AuthzContext,
    query: { status?: string; studentId?: string; search?: string }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const db = this.repo.getDb();
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));
    const studentsById = new Map(
      db.tables.students
        .filter((s) => s.schoolId === scope.schoolId && s.deletedAt === null)
        .map((s) => [s.id, s])
    );

    const search = query.search?.trim().toLowerCase() ?? '';
    const items = this.repo
      .listLinksForSchool(scope.schoolId)
      .filter((link) => {
        if (query.status && link.status !== query.status) return false;
        if (query.studentId && link.studentId !== query.studentId) return false;
        const student = studentsById.get(link.studentId);
        if (!student) return false;
        if (scope.allowedCampusIds && !scope.allowedCampusIds.includes(student.campusId)) {
          return false;
        }
        if (search) {
          const parent = this.repo.findUserById(link.parentUserId);
          const studentName = [student.firstName, student.middleName, student.lastName]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          const haystack = `${studentName} ${student.admissionNumber.toLowerCase()} ${parent?.fullName.toLowerCase() ?? ''} ${parent?.email.toLowerCase() ?? ''}`;
          if (!haystack.includes(search)) return false;
        }
        return true;
      })
      .map((link) => {
        const student = studentsById.get(link.studentId)!;
        const parent = this.repo.findUserById(link.parentUserId);
        const guardianRow = db.tables.guardians.find(
          (g) => g.schoolId === scope.schoolId && g.deletedAt === null && g.userId === link.parentUserId
        );
        const profile = this.repo.getParentProfile(scope.schoolId, link.parentUserId);
        return {
          ...link,
          studentName: [student.firstName, student.middleName, student.lastName]
            .filter(Boolean)
            .join(' '),
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
          campusId: student.campusId,
          campusName: campusesById.get(student.campusId)?.name ?? 'Campus',
          parentName: parent?.fullName ?? guardianRow?.fullName ?? 'Parent',
          parentEmail: parent?.email ?? guardianRow?.email ?? null,
          parentPhone: guardianRow?.phone ?? null,
          preferredLanguage: profile?.preferredLanguage ?? 'en',
        };
      });

    return { links: items };
  }

  public claimChild(
    ctx: AuthzContext,
    input: ClaimChildInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const student = this.repo.findStudentByAdmissionNumber(schoolId, input.admissionNumber);
    if (!student) {
      throw new ApiError(
        404,
        'STUDENT_NOT_FOUND',
        `No enrolled student with admission number "${input.admissionNumber}" was found in this school.`
      );
    }

    const db = this.repo.getDb();
    const existing = this.repo.findLinkByPair(schoolId, ctx.userId, student.id);
    if (existing && existing.status === 'active') {
      throw new ApiError(409, 'CHILD_ALREADY_LINKED', 'This child is already linked to your account.');
    }

    const callerPhone = input.phone ? normalizeKenyanPhone(input.phone) : null;
    const myGuardianPhones = db.tables.guardians
      .filter((g) => g.schoolId === schoolId && g.deletedAt === null && g.userId === ctx.userId)
      .map((g) => normalizePhoneCanonical(g.phone))
      .filter(Boolean);

    const candidatePhones = new Set<string>([
      ...(callerPhone ? [normalizePhoneCanonical(callerPhone)] : []),
      ...myGuardianPhones,
    ]);

    const studentGuardianIds = db.tables.studentGuardians
      .filter((sg) => sg.schoolId === schoolId && sg.studentId === student.id && sg.deletedAt === null)
      .map((sg) => sg.guardianId);
    const studentGuardianPhones = db.tables.guardians
      .filter((g) => studentGuardianIds.includes(g.id) && g.deletedAt === null)
      .map((g) => normalizePhoneCanonical(g.phone))
      .filter(Boolean);

    const phoneMatchesAdmissionRecord = studentGuardianPhones.some((p) => candidatePhones.has(p));
    const status = phoneMatchesAdmissionRecord ? 'active' : 'pending_verification';
    const now = new Date().toISOString();

    this.ensureParentMembershipAndProfile({
      organizationId,
      schoolId,
      userId: ctx.userId,
    });

    const link = existing
      ? this.repo.updateLink(existing.id, schoolId, {
          relationship: input.relationship,
          status,
          verifiedAt: status === 'active' ? now : null,
        })!
      : this.repo.insertLink({
          id: generateUuid(),
          organizationId,
          schoolId,
          parentUserId: ctx.userId,
          studentId: student.id,
          relationship: input.relationship,
          isPrimaryContact: false,
          canViewAcademics: true,
          canViewFinance: true,
          isAuthorizedPickup: true,
          status,
          linkedBy: ctx.userId,
          verifiedAt: status === 'active' ? now : null,
          createdAt: now,
          updatedAt: now,
        });

    if (status === 'active') {
      const callerUser = this.repo.findUserById(ctx.userId);
      const matchedGuardianPhone =
        (callerPhone ? `+${callerPhone}` : null) ??
        db.tables.guardians.find((g) => studentGuardianIds.includes(g.id))?.phone ??
        '+254700000000';
      this.repo.ensureLegacyGuardianSync({
        organizationId,
        schoolId,
        studentId: student.id,
        userId: ctx.userId,
        fullName: callerUser?.fullName ?? 'Parent',
        phone: matchedGuardianPhone,
        email: callerUser?.email ?? null,
        relationship: input.relationship,
        isPrimary: false,
      });
    }

    this.audit.record({
      organizationId,
      schoolId,
      campusId: student.campusId,
      actorUserId: ctx.userId,
      action: status === 'active' ? 'parent.child_claimed_auto_verified' : 'parent.child_claim_pending',
      entityType: 'parent_student_link',
      entityId: link.id,
      metadata: {
        studentId: student.id,
        admissionNumber: student.admissionNumber,
        status,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      link,
      autoVerified: status === 'active',
      message:
        status === 'active'
          ? `${student.firstName} ${student.lastName} verified and linked to your family portal.`
          : 'Claim submitted and pending Campus Admin verification because the phone number did not auto-match the admission record.',
    };
  }

  public listParentChildren(ctx: AuthzContext) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const db = this.repo.getDb();
    const school = this.repo.findSchoolById(actor.schoolId);
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));

    const activeLinks = this.getEffectiveActiveLinksForParent(actor.schoolId, actor.userId);
    const children = activeLinks
      .map((link) => {
        const student = this.repo.findStudentInSchool(actor.schoolId, link.studentId);
        if (!student) return null;
        const campus = campusesById.get(student.campusId);
        return {
          id: student.id,
          fullName: [student.firstName, student.middleName, student.lastName]
            .filter(Boolean)
            .join(' '),
          firstName: student.firstName,
          lastName: student.lastName,
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          gradeLevelId: this.resolveStudentGradeId(actor.schoolId, student.id, student.gradeLevel),
          classSectionId: this.resolveStudentClassSectionId(actor.schoolId, student.id),
          stream: student.stream,
          campusId: student.campusId,
          campusName: campus?.name ?? 'Main Campus',
          schoolId: actor.schoolId,
          schoolName: school?.name ?? 'School',
          boardingPreference: student.boardingPreference,
          linkId: link.id,
          relationship: link.relationship,
          isPrimaryContact: link.isPrimaryContact,
          canViewAcademics: link.canViewAcademics,
          canViewFinance: link.canViewFinance,
          isAuthorizedPickup: link.isAuthorizedPickup,
          status: link.status,
        };
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const pendingClaims = this.repo
      .listParentLinksForParent(actor.schoolId, actor.userId)
      .filter((l) => l.status === 'pending_verification')
      .map((l) => {
        const student = this.repo.findStudentInSchool(actor.schoolId, l.studentId);
        return {
          linkId: l.id,
          studentId: l.studentId,
          studentName: student
            ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
            : 'Student',
          admissionNumber: student?.admissionNumber ?? '',
          status: l.status,
          requestedAt: l.createdAt,
        };
      });

    return { children, pendingClaims };
  }

  public getParentProfile(ctx: AuthzContext) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const profile = this.ensureParentMembershipAndProfile({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      userId: actor.userId,
    });
    const user = this.repo.findUserById(actor.userId);
    const guardian = this.repo.getDb().tables.guardians.find(
      (g) => g.schoolId === actor.schoolId && g.deletedAt === null && g.userId === actor.userId
    );
    return {
      profile: {
        userId: profile.userId,
        schoolId: profile.schoolId,
        fullName: user?.fullName ?? guardian?.fullName ?? 'Parent',
        email: user?.email ?? null,
        phone: guardian?.phone ?? null,
        preferredLanguage: profile.preferredLanguage,
        notificationPreferences: profile.notificationPreferences,
        hasNationalId: Boolean(profile.nationalIdEncrypted),
        updatedAt: profile.updatedAt,
      },
    };
  }

  public updateParentProfile(ctx: AuthzContext, patch: UpdateParentProfileInput) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const current = this.ensureParentMembershipAndProfile({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      userId: actor.userId,
    });
    const encKey = this.config.get().twoFactorEncryptionKey;
    const nextNationalIdEnc =
      patch.nationalId !== undefined
        ? patch.nationalId
          ? encryptSecret(patch.nationalId, encKey)
          : null
        : current.nationalIdEncrypted;

    const updated = this.repo.upsertParentProfile({
      ...current,
      nationalIdEncrypted: nextNationalIdEnc,
      preferredLanguage: patch.preferredLanguage ?? current.preferredLanguage,
      notificationPreferences: {
        ...current.notificationPreferences,
        ...(patch.notificationPreferences ?? {}),
      },
      updatedAt: new Date().toISOString(),
    });

    return {
      profile: {
        userId: updated.userId,
        schoolId: updated.schoolId,
        preferredLanguage: updated.preferredLanguage,
        notificationPreferences: updated.notificationPreferences,
        hasNationalId: Boolean(updated.nationalIdEncrypted),
        updatedAt: updated.updatedAt,
      },
    };
  }

  // =========================================================================
  // PHASE 2: Unified Multi-Child Dashboard & Cross-Module Read Portal
  // =========================================================================

  public async getParentDashboard(ctx: AuthzContext) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const db = this.repo.getDb();
    const school = this.repo.findSchoolById(actor.schoolId);
    const profile = this.ensureParentMembershipAndProfile({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      userId: actor.userId,
    });

    const activeLinks = this.getEffectiveActiveLinksForParent(actor.schoolId, actor.userId);
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));
    const { ymd: todayYmd } = getNairobiClock(new Date());
    const currentMonthPrefix = todayYmd.slice(0, 7);
    const nowMs = Date.now();

    // Batch lookup structures once for all children (O(1) lookup, zero N+1)
    const schoolAnnouncements = this.repo.listAnnouncementsForSchool(actor.schoolId);
    const myAcks = this.repo.listAcknowledgmentsForParent(actor.schoolId, actor.userId);
    const ackKeySet = new Set(myAcks.map((a) => `${a.announcementId}:${a.studentId}`));

    const financeStore = db.tables.finance as { mpesaStandingOrders?: Array<{ schoolId: string; studentId: string; status: string }> } | undefined;
    const standingOrdersByStudent = new Map<string, string>();
    for (const so of financeStore?.mpesaStandingOrders ?? []) {
      if (so.schoolId === actor.schoolId && !standingOrdersByStudent.has(so.studentId)) {
        standingOrdersByStudent.set(so.studentId, so.status);
      }
    }

    const childCards = await Promise.all(
      activeLinks.map(async (link) => {
        const student = this.repo.findStudentInSchool(actor.schoolId, link.studentId);
        if (!student) return null;
        const campus = campusesById.get(student.campusId);
        const gradeId = this.resolveStudentGradeId(actor.schoolId, student.id, student.gradeLevel);
        const classId = this.resolveStudentClassSectionId(actor.schoolId, student.id);
        const fullName = [student.firstName, student.middleName, student.lastName]
          .filter(Boolean)
          .join(' ');

        // Academics metrics (strictly gated by can_view_academics)
        let academics: {
          restricted: boolean;
          pendingAssignments: number;
          overdueAssignments: number;
          holidayWorkCount: number;
          latestReportCard: {
            id: string;
            termLabel: string;
            overallGrade: string;
            overallScore: number | null;
          } | null;
        };

        if (!link.canViewAcademics) {
          academics = {
            restricted: true,
            pendingAssignments: 0,
            overdueAssignments: 0,
            holidayWorkCount: 0,
            latestReportCard: null,
          };
        } else {
          let pendingAssignments = 0;
          let overdueAssignments = 0;
          let holidayWorkCount = 0;

          const publishedAssignments = db.tables.assignments.filter(
            (a) => a.schoolId === actor.schoolId && a.status === 'published'
          );
          for (const asg of publishedAssignments) {
            const sub = db.tables.assignmentSubmissions.find(
              (s) =>
                s.schoolId === actor.schoolId &&
                s.assignmentId === asg.id &&
                s.studentId === student.id
            );
            const belongsToChild = Boolean(sub) || (classId !== null && asg.classSectionId === classId);
            if (!belongsToChild) continue;
            const status = sub?.status ?? 'pending';
            if (status === 'pending' || status === 'returned') {
              pendingAssignments += 1;
              if (Date.parse(asg.dueAt) < nowMs) overdueAssignments += 1;
            }
            if (asg.category === 'holiday_work') {
              holidayWorkCount += 1;
            }
          }

          const latestRc = this.repo.listReportCardsForStudent(actor.schoolId, student.id)[0] ?? null;
          academics = {
            restricted: false,
            pendingAssignments,
            overdueAssignments,
            holidayWorkCount,
            latestReportCard: latestRc
              ? {
                  id: latestRc.id,
                  termLabel: latestRc.termLabel,
                  overallGrade: latestRc.overallGrade,
                  overallScore: latestRc.overallScore,
                }
              : null,
          };
        }

        // Finance metrics (strictly gated by can_view_finance)
        let finance: {
          restricted: boolean;
          currency: string;
          totalInvoiced: number | null;
          totalPaid: number | null;
          outstandingBalance: number | null;
          ratibaStatus: string | null;
          lastReceiptNumber: string | null;
          lastReceiptDate: string | null;
        };

        if (!link.canViewFinance) {
          finance = {
            restricted: true,
            currency: 'KES',
            totalInvoiced: null,
            totalPaid: null,
            outstandingBalance: null,
            ratibaStatus: null,
            lastReceiptNumber: null,
            lastReceiptDate: null,
          };
        } else {
          const summary = this.financeInvoicing.getParentChildFinanceSummary(ctx, student.id);
          const latestPayment = summary.payments[0] ?? null;
          finance = {
            restricted: false,
            currency: summary.currency,
            totalInvoiced: summary.summary.totalInvoiced,
            totalPaid: summary.summary.totalPaid,
            outstandingBalance: summary.summary.outstandingBalance,
            ratibaStatus: standingOrdersByStudent.get(student.id) ?? null,
            lastReceiptNumber: latestPayment?.receiptNumber ?? null,
            lastReceiptDate: latestPayment?.paidAt ?? null,
          };
        }

        // Attendance summary
        const monthAttendance = this.repo.listAttendanceForStudent(
          actor.schoolId,
          student.id,
          currentMonthPrefix
        );
        const todayAtt = monthAttendance.find((a) => a.attendanceDate === todayYmd) ?? null;
        const presentDays = monthAttendance.filter(
          (a) => a.status === 'present' || a.status === 'late'
        ).length;

        // Targeted unread / unacknowledged circulars count
        const unreadCircularsCount = schoolAnnouncements.filter((ann) => {
          const campusOk = ann.campusId === null || ann.campusId === student.campusId;
          const gradeOk =
            ann.targetGradeId === null || (gradeId !== null && ann.targetGradeId === gradeId);
          if (!campusOk || !gradeOk) return false;
          if (ann.requiresAcknowledgment) {
            return !ackKeySet.has(`${ann.id}:${student.id}`);
          }
          return false;
        }).length;

        const pendingLeaves = this.repo
          .listLeaveRequests(actor.schoolId)
          .filter((lv) => lv.studentId === student.id && lv.status === 'pending').length;

        return {
          studentId: student.id,
          fullName,
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
          campusId: student.campusId,
          campusName: campus?.name ?? 'Campus',
          boardingPreference: student.boardingPreference,
          permissions: {
            relationship: link.relationship,
            isPrimaryContact: link.isPrimaryContact,
            canViewAcademics: link.canViewAcademics,
            canViewFinance: link.canViewFinance,
            isAuthorizedPickup: link.isAuthorizedPickup,
          },
          academics,
          finance,
          attendance: {
            todayStatus: todayAtt?.status ?? 'not_marked',
            presentDaysThisMonth: presentDays,
            totalDaysThisMonth: monthAttendance.length,
          },
          unreadCircularsCount,
          pendingLeaveRequestsCount: pendingLeaves,
        };
      })
    );

    const children = childCards.filter((c): c is NonNullable<typeof c> => Boolean(c));
    const totalPendingAssignments = children.reduce(
      (sum, c) => sum + c.academics.pendingAssignments,
      0
    );
    const totalOverdueAssignments = children.reduce(
      (sum, c) => sum + c.academics.overdueAssignments,
      0
    );
    const totalOutstandingBalance = children.reduce(
      (sum, c) => sum + (c.finance.outstandingBalance ?? 0),
      0
    );
    const unreadCircularsCount = children.reduce((sum, c) => sum + c.unreadCircularsCount, 0);
    const pendingLeaveRequestsCount = children.reduce(
      (sum, c) => sum + c.pendingLeaveRequestsCount,
      0
    );

    return {
      schoolId: actor.schoolId,
      schoolName: school?.name ?? 'School',
      preferredLanguage: profile.preferredLanguage,
      children,
      summaryTotals: {
        totalChildren: children.length,
        totalPendingAssignments,
        totalOverdueAssignments,
        totalOutstandingBalance,
        unreadCircularsCount,
        pendingLeaveRequestsCount,
      },
    };
  }

  public getChildOverview(ctx: AuthzContext, studentId: string) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const link = verifyGuardianLink(this.repo.getDb(), {
      schoolId: actor.schoolId,
      organizationId: actor.organizationId,
      parentUserId: actor.userId,
      studentId,
    });
    const db = this.repo.getDb();
    const student = this.repo.findStudentInSchool(actor.schoolId, studentId)!;
    const campus = db.tables.campuses.find((c) => c.id === student.campusId);
    const classId = this.resolveStudentClassSectionId(actor.schoolId, studentId);
    const classRecord = classId ? db.tables.classes.find((c) => c.id === classId) : null;

    let classTeacher: { fullName: string; email: string; phone: string } | null = null;
    if (classId) {
      const ta = db.tables.teacherAssignments.find(
        (t) =>
          t.schoolId === actor.schoolId &&
          t.classId === classId &&
          t.deletedAt === null &&
          t.roleType === 'CLASS_TEACHER'
      );
      if (ta) {
        const staff = db.tables.staffProfiles.find((s) => s.id === ta.staffId && s.deletedAt === null);
        if (staff) {
          classTeacher = {
            fullName: staff.fullName,
            email: staff.email ?? '',
            phone: staff.phone ?? '',
          };
        }
      }
    }

    const attendanceSummary = link.canViewAcademics
      ? this.getChildAttendance(ctx, studentId).summary
      : null;
    const reportCards = link.canViewAcademics
      ? this.repo.listReportCardsForStudent(actor.schoolId, studentId)
      : [];
    const financeSummary = link.canViewFinance
      ? this.financeInvoicing.getParentChildFinanceSummary(ctx, studentId)
      : null;
    const leaveRequests = this.repo
      .listLeaveRequests(actor.schoolId)
      .filter((l) => l.studentId === studentId);
    const authorizedPickups = link.isAuthorizedPickup
      ? this.repo
          .listAuthorizedPickups(actor.schoolId, studentId, true)
          .map(({ nationalIdEncrypted: _omit, ...rest }) => rest)
      : [];

    return {
      student: {
        id: student.id,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        className: classRecord?.name ?? null,
        campusId: student.campusId,
        campusName: campus?.name ?? 'Campus',
        boardingPreference: student.boardingPreference,
        allergies: student.allergies ?? null,
      },
      permissions: {
        relationship: link.relationship,
        isPrimaryContact: link.isPrimaryContact,
        canViewAcademics: link.canViewAcademics,
        canViewFinance: link.canViewFinance,
        isAuthorizedPickup: link.isAuthorizedPickup,
      },
      classTeacher,
      attendanceSummary,
      reportCards,
      financeSummary,
      leaveRequestsCount: leaveRequests.length,
      activePickupsCount: authorizedPickups.length,
    };
  }

  public getChildAttendance(ctx: AuthzContext, studentId: string, month?: string) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const db = this.repo.getDb();
    verifyGuardianLink(
      db,
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAcademics: true }
    );
    const student = this.repo.findStudentInSchool(actor.schoolId, studentId)!;
    const targetMonth = month || getNairobiClock(new Date()).ymd.slice(0, 7);

    const isExcludedHoliday = (ymd: string) => {
      const campusMatch = db.tables.schoolCalendarExceptions.find(
        (e) =>
          e.schoolId === actor.schoolId &&
          e.campusId === student.campusId &&
          e.exceptionDate === ymd
      );
      if (campusMatch) return !campusMatch.isInstructionalDay;
      const schoolMatch = db.tables.schoolCalendarExceptions.find(
        (e) =>
          e.schoolId === actor.schoolId &&
          e.campusId === null &&
          e.exceptionDate === ymd
      );
      return Boolean(schoolMatch && !schoolMatch.isInstructionalDay);
    };

    const byDate = new Map<
      string,
      {
        id: string;
        attendanceDate: string;
        status: string;
        sessionType?: string;
        arrivalTime?: string | null;
        leaveRequestId?: string | null;
        remarks: string | null;
      }
    >();

    for (const legacy of this.repo.listAttendanceForStudent(actor.schoolId, studentId)) {
      if (isExcludedHoliday(legacy.attendanceDate)) continue;
      byDate.set(legacy.attendanceDate, {
        id: legacy.id,
        attendanceDate: legacy.attendanceDate,
        status: legacy.status,
        sessionType: 'morning',
        arrivalTime: null,
        leaveRequestId: null,
        remarks: legacy.remarks,
      });
    }

    const sessionById = new Map(
      db.tables.attendanceSessions
        .filter((s) => s.schoolId === actor.schoolId && s.status !== 'draft')
        .map((s) => [s.id, s])
    );

    const sessionPairs = db.tables.attendanceRecords
      .filter((r) => r.schoolId === actor.schoolId && r.studentId === studentId)
      .map((r) => ({ record: r, session: sessionById.get(r.sessionId) }))
      .filter((p): p is { record: typeof p.record; session: NonNullable<typeof p.session> } =>
        Boolean(p.session)
      )
      .sort((a, b) => {
        if (a.session.sessionDate !== b.session.sessionDate) {
          return a.session.sessionDate.localeCompare(b.session.sessionDate);
        }
        return a.session.sessionType === 'morning' ? -1 : 1;
      });

    for (const { record, session } of sessionPairs) {
      if (isExcludedHoliday(session.sessionDate)) continue;
      const existing = byDate.get(session.sessionDate);
      if (!existing || session.sessionType === 'morning') {
        byDate.set(session.sessionDate, {
          id: record.id,
          attendanceDate: session.sessionDate,
          status: record.status,
          sessionType: session.sessionType,
          arrivalTime: record.arrivalTime,
          leaveRequestId: record.leaveRequestId,
          remarks: record.remarks,
        });
      }
    }

    const allRecords = Array.from(byDate.values()).sort((a, b) =>
      a.attendanceDate.localeCompare(b.attendanceDate)
    );
    const records = allRecords.filter((r) => r.attendanceDate.startsWith(targetMonth));

    const summarize = (list: typeof allRecords) => {
      const present = list.filter((r) => r.status === 'present').length;
      const late = list.filter((r) => r.status === 'late').length;
      const absent = list.filter((r) => r.status === 'absent').length;
      const excused = list.filter((r) => r.status === 'excused').length;
      const sickBay = list.filter((r) => r.status === 'sick_bay').length;
      const sentHome = list.filter((r) => r.status === 'sent_home').length;
      const total = list.length;
      const attendanceRate = total > 0 ? Math.round(((present + late) / total) * 100) : 100;
      return {
        present,
        late,
        absent,
        excused,
        sickBay,
        sentHome,
        total,
        attendanceRate,
      };
    };

    const currentTerm = db.tables.terms.find(
      (t) => t.schoolId === actor.schoolId && t.isCurrent && t.deletedAt === null
    );
    const termRecords = currentTerm
      ? allRecords.filter(
          (r) => r.attendanceDate >= currentTerm.startDate && r.attendanceDate <= currentTerm.endDate
        )
      : allRecords;

    const calendarExceptions = db.tables.schoolCalendarExceptions
      .filter(
        (e) =>
          e.schoolId === actor.schoolId &&
          (e.campusId === null || e.campusId === student.campusId) &&
          e.exceptionDate.startsWith(targetMonth)
      )
      .sort((a, b) => a.exceptionDate.localeCompare(b.exceptionDate));

    return {
      month: targetMonth,
      records,
      summary: summarize(records),
      termSummary: summarize(termRecords),
      calendarExceptions,
    };
  }

  public listChildReportCards(ctx: AuthzContext, studentId: string): { reportCards: ReportCardRecord[] } {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(
      this.repo.getDb(),
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAcademics: true }
    );
    return {
      reportCards: this.repo.listReportCardsForStudent(actor.schoolId, studentId),
    };
  }

  public downloadChildReportCardPdf(ctx: AuthzContext, studentId: string, reportCardId: string) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(
      this.repo.getDb(),
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAcademics: true }
    );
    const reportCard = this.repo.findReportCard(actor.schoolId, studentId, reportCardId);
    if (!reportCard) {
      throw new ApiError(404, 'REPORT_CARD_NOT_FOUND', 'Report card not found.');
    }
    const db = this.repo.getDb();
    const student = this.repo.findStudentInSchool(actor.schoolId, studentId)!;
    const school = this.repo.findSchoolById(actor.schoolId);
    const campus = db.tables.campuses.find((c) => c.id === student.campusId);

    return this.pdf.generateReportCardPdf({
      schoolName: school?.name ?? 'Darasa360 School',
      campusName: campus?.name ?? 'Main Campus',
      studentName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
      admissionNumber: student.admissionNumber,
      gradeLevel: student.gradeLevel,
      stream: student.stream,
      reportCard,
    });
  }

  // =========================================================================
  // PHASE 3: Absence/Leave Notes & Gate Pickup Security
  // =========================================================================

  public createLeaveRequest(
    ctx: AuthzContext,
    studentId: string,
    input: CreateLeaveRequestInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(this.repo.getDb(), {
      schoolId: actor.schoolId,
      organizationId: actor.organizationId,
      parentUserId: actor.userId,
      studentId,
    });
    const student = this.repo.findStudentInSchool(actor.schoolId, studentId)!;
    const now = new Date().toISOString();

    const leave = this.repo.insertLeaveRequest({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      studentId: student.id,
      parentUserId: actor.userId,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.endDate,
      reason: input.reason.trim(),
      attachmentUrl: input.attachmentUrl?.trim() || null,
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      reviewNotes: null,
      createdAt: now,
      updatedAt: now,
    });

    const studentName = [student.firstName, student.middleName, student.lastName]
      .filter(Boolean)
      .join(' ');
    const alerts = this.worker.enqueueLeaveSubmissionAlerts({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      studentId: student.id,
      studentName,
      leaveRequestId: leave.id,
      leaveType: leave.leaveType,
      startDate: leave.startDate,
      endDate: leave.endDate,
    });

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      actorUserId: actor.userId,
      action: 'parent.leave_requested',
      entityType: 'parent_leave_request',
      entityId: leave.id,
      metadata: { studentId: student.id, leaveType: leave.leaveType, alertsSent: alerts.length },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'ParentLeaveRequested',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: actor.userId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      payload: {
        leaveRequestId: leave.id,
        studentId: student.id,
        alertsSent: alerts.length,
      },
    });

    return { leaveRequest: leave, alertsDispatched: alerts.length };
  }

  public listChildLeaveRequests(ctx: AuthzContext, studentId: string) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(this.repo.getDb(), {
      schoolId: actor.schoolId,
      organizationId: actor.organizationId,
      parentUserId: actor.userId,
      studentId,
    });
    const leaveRequests = this.repo
      .listLeaveRequests(actor.schoolId)
      .filter((l) => l.studentId === studentId);
    return { leaveRequests };
  }

  public listStaffLeaveRequests(
    ctx: AuthzContext,
    query: { status?: string; campusId?: string; studentId?: string }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin', 'teacher', 'nurse']);
    const db = this.repo.getDb();
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));

    let teacherClassIds: Set<string> | null = null;
    if (scope.roleTier === 'teacher') {
      const staff = db.tables.staffProfiles.find(
        (st) => st.schoolId === scope.schoolId && st.userId === scope.userId && st.deletedAt === null
      );
      teacherClassIds = new Set(
        staff
          ? db.tables.teacherAssignments
              .filter((ta) => ta.schoolId === scope.schoolId && ta.staffId === staff.id && ta.deletedAt === null)
              .map((ta) => ta.classId)
          : []
      );
    }

    const items = this.repo
      .listLeaveRequests(scope.schoolId)
      .filter((l) => {
        if (query.status && l.status !== query.status) return false;
        if (query.campusId && l.campusId !== query.campusId) return false;
        if (query.studentId && l.studentId !== query.studentId) return false;
        if (scope.allowedCampusIds && !scope.allowedCampusIds.includes(l.campusId)) return false;
        if (teacherClassIds) {
          const studentClassId = this.resolveStudentClassSectionId(scope.schoolId, l.studentId);
          if (!studentClassId || !teacherClassIds.has(studentClassId)) return false;
        }
        return true;
      })
      .map((l) => {
        const student = this.repo.findStudentInSchool(scope.schoolId, l.studentId);
        const parent = this.repo.findUserById(l.parentUserId);
        return {
          ...l,
          studentName: student
            ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
            : 'Student',
          admissionNumber: student?.admissionNumber ?? '',
          gradeLevel: student?.gradeLevel ?? '',
          campusName: campusesById.get(l.campusId)?.name ?? 'Campus',
          parentName: parent?.fullName ?? 'Parent',
        };
      });

    return { leaveRequests: items };
  }

  public acknowledgeLeaveRequest(
    ctx: AuthzContext,
    leaveId: string,
    input: AcknowledgeLeaveRequestInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin', 'teacher', 'nurse']);
    const existing = this.repo.findLeaveRequestById(scope.schoolId, leaveId);
    if (!existing) {
      throw new ApiError(404, 'LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    }
    const student = this.repo.findStudentInSchool(scope.schoolId, existing.studentId);
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    }

    if (scope.roleTier === 'campus_admin' || scope.roleTier === 'nurse') {
      assertCampusAccess(scope, student.campusId);
    } else if (scope.roleTier === 'teacher') {
      const db = this.repo.getDb();
      const staff = db.tables.staffProfiles.find(
        (st) => st.schoolId === scope.schoolId && st.userId === scope.userId && st.deletedAt === null
      );
      const classId = this.resolveStudentClassSectionId(scope.schoolId, student.id);
      const isAssignedTeacher =
        Boolean(staff) &&
        Boolean(classId) &&
        db.tables.teacherAssignments.some(
          (ta) =>
            ta.schoolId === scope.schoolId &&
            ta.staffId === staff!.id &&
            ta.classId === classId &&
            ta.deletedAt === null
        );
      if (!isAssignedTeacher) {
        throw new ApiError(
          403,
          'FORBIDDEN_TEACHER_CLASS_SCOPE',
          'Teachers can only acknowledge leave requests for students in their assigned classes.'
        );
      }
    }

    const now = new Date().toISOString();
    const updated = this.repo.updateLeaveRequest(leaveId, scope.schoolId, {
      status: input.status,
      reviewedBy: scope.userId,
      reviewedAt: now,
      reviewNotes: input.reviewNotes?.trim() || null,
    })!;

    let excusedDaysCount = 0;
    if (input.markAttendanceExcused && input.status !== 'rejected') {
      const classId = this.resolveStudentClassSectionId(scope.schoolId, student.id);
      const days = enumerateDateRangeYmd(existing.startDate, existing.endDate);
      for (const ymd of days) {
        this.repo.upsertAttendance({
          id: generateUuid(),
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: student.campusId,
          studentId: student.id,
          classSectionId: classId,
          attendanceDate: ymd,
          status: 'excused',
          remarks: `Excused leave: ${existing.leaveType.replace(/_/g, ' ')}`,
          recordedBy: scope.userId,
          createdAt: now,
          updatedAt: now,
        });
        excusedDaysCount += 1;
      }
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      actorUserId: scope.userId,
      action: 'parent.leave_reviewed',
      entityType: 'parent_leave_request',
      entityId: updated.id,
      metadata: { status: updated.status, excusedDaysCount },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'ParentLeaveReviewed',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: scope.userId,
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: student.campusId,
      payload: {
        leaveRequestId: updated.id,
        status: updated.status,
        excusedDaysCount,
      },
    });

    return { leaveRequest: updated, excusedDaysCount };
  }

  public listChildAuthorizedPickups(ctx: AuthzContext, studentId: string) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(
      this.repo.getDb(),
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAuthorizedPickup: true }
    );

    const pickups = this.repo
      .listAuthorizedPickups(actor.schoolId, studentId, false)
      .map(({ nationalIdEncrypted: _omit, ...safe }) => safe);
    return { pickups };
  }

  public createChildAuthorizedPickup(
    ctx: AuthzContext,
    studentId: string,
    input: CreateAuthorizedPickupInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(
      this.repo.getDb(),
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAuthorizedPickup: true }
    );

    const student = this.repo.findStudentInSchool(actor.schoolId, studentId)!;
    const normalizedPhone = normalizeKenyanPhone(input.phone);
    const encKey = this.config.get().twoFactorEncryptionKey;
    const cleanNationalId = input.nationalId?.trim() || null;
    const now = new Date().toISOString();

    const record = this.repo.insertAuthorizedPickup({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      studentId: student.id,
      registeredByParentId: actor.userId,
      fullName: input.fullName.trim(),
      relationship: input.relationship.trim(),
      phone: `+${normalizedPhone}`,
      nationalIdEncrypted: cleanNationalId ? encryptSecret(cleanNationalId, encKey) : null,
      nationalIdLast4: cleanNationalId ? cleanNationalId.slice(-4) : null,
      photoUrl: input.photoUrl?.trim() || null,
      validUntil: input.validUntil ?? null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      actorUserId: actor.userId,
      action: 'parent.authorized_pickup_created',
      entityType: 'authorized_pickup',
      entityId: record.id,
      metadata: { studentId: student.id, relationship: record.relationship },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'AuthorizedPickupRegistered',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: actor.userId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      payload: {
        pickupId: record.id,
        studentId: student.id,
      },
    });

    const { nationalIdEncrypted: _omit, ...safe } = record;
    return { pickup: safe };
  }

  public updateChildAuthorizedPickup(
    ctx: AuthzContext,
    studentId: string,
    pickupId: string,
    input: UpdateAuthorizedPickupInput
  ) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(
      this.repo.getDb(),
      {
        schoolId: actor.schoolId,
        organizationId: actor.organizationId,
        parentUserId: actor.userId,
        studentId,
      },
      { requireAuthorizedPickup: true }
    );

    const existing = this.repo.findAuthorizedPickup(actor.schoolId, studentId, pickupId);
    if (!existing) {
      throw new ApiError(404, 'AUTHORIZED_PICKUP_NOT_FOUND', 'Authorized pickup record not found.');
    }

    const encKey = this.config.get().twoFactorEncryptionKey;
    const patch: Partial<AuthorizedPickupRecord> = {};
    if (input.fullName !== undefined) patch.fullName = input.fullName.trim();
    if (input.relationship !== undefined) patch.relationship = input.relationship.trim();
    if (input.phone !== undefined) patch.phone = `+${normalizeKenyanPhone(input.phone)}`;
    if (input.photoUrl !== undefined) patch.photoUrl = input.photoUrl?.trim() || null;
    if (input.validUntil !== undefined) patch.validUntil = input.validUntil ?? null;
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.nationalId !== undefined) {
      const clean = input.nationalId?.trim() || null;
      patch.nationalIdEncrypted = clean ? encryptSecret(clean, encKey) : null;
      patch.nationalIdLast4 = clean ? clean.slice(-4) : null;
    }

    const updated = this.repo.updateAuthorizedPickup(pickupId, actor.schoolId, patch)!;
    const { nationalIdEncrypted: _omit, ...safe } = updated;
    return { pickup: safe };
  }

  public getCampusGateAuthorizedPickups(ctx: AuthzContext, studentId: string) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin', 'gate_security']);
    const student = this.repo.findStudentInSchool(scope.schoolId, studentId);
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }
    assertCampusAccess(scope, student.campusId);

    const db = this.repo.getDb();
    const campus = db.tables.campuses.find((c) => c.id === student.campusId);
    const nowMs = Date.now();

    // Active authorized guardians from parent_student_links
    const authorizedGuardians = this.repo
      .listLinksForSchool(scope.schoolId)
      .filter(
        (l) =>
          l.studentId === student.id &&
          l.status === 'active' &&
          l.isAuthorizedPickup
      )
      .map((l) => {
        const user = this.repo.findUserById(l.parentUserId);
        const guardian = db.tables.guardians.find(
          (g) => g.schoolId === scope.schoolId && g.deletedAt === null && g.userId === l.parentUserId
        );
        return {
          source: 'guardian_link' as const,
          id: l.id,
          fullName: user?.fullName ?? guardian?.fullName ?? 'Guardian',
          relationship: l.relationship,
          phone: guardian?.phone ?? null,
          isPrimaryContact: l.isPrimaryContact,
          photoUrl: null,
          validUntil: null,
        };
      });

    // Active delegated pickups (strictly exclude deactivated or expired)
    const delegatedPickups = this.repo
      .listAuthorizedPickups(scope.schoolId, student.id, true)
      .filter((p) => !p.validUntil || Date.parse(p.validUntil) >= nowMs)
      .map((p) => ({
        source: 'authorized_pickup' as const,
        id: p.id,
        fullName: p.fullName,
        relationship: p.relationship,
        phone: p.phone,
        nationalIdLast4: p.nationalIdLast4,
        photoUrl: p.photoUrl,
        validUntil: p.validUntil,
      }));

    return {
      student: {
        id: student.id,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        campusId: student.campusId,
        campusName: campus?.name ?? 'Campus',
      },
      authorizedGuardians,
      delegatedPickups,
    };
  }

  // =========================================================================
  // PHASE 4: School Circulars, Digital Consent Signatures & Consolidated Digests
  // =========================================================================

  public listParentAnnouncements(ctx: AuthzContext) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    const db = this.repo.getDb();
    const activeLinks = this.getEffectiveActiveLinksForParent(actor.schoolId, actor.userId);
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));
    const gradesById = new Map(db.tables.gradeLevels.map((g) => [g.id, g]));

    const linkedChildren = activeLinks
      .map((l) => {
        const stu = this.repo.findStudentInSchool(actor.schoolId, l.studentId);
        if (!stu) return null;
        return {
          studentId: stu.id,
          fullName: [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' '),
          campusId: stu.campusId,
          gradeLevel: stu.gradeLevel,
          gradeId: this.resolveStudentGradeId(actor.schoolId, stu.id, stu.gradeLevel),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const myAcks = this.repo.listAcknowledgmentsForParent(actor.schoolId, actor.userId);
    const ackMap = new Map(myAcks.map((a) => [`${a.announcementId}:${a.studentId}`, a]));

    const announcements = this.repo
      .listAnnouncementsForSchool(actor.schoolId)
      .map((ann) => {
        const targetedChildren = linkedChildren.filter((child) => {
          const campusOk = ann.campusId === null || ann.campusId === child.campusId;
          const gradeOk =
            ann.targetGradeId === null ||
            (child.gradeId !== null && ann.targetGradeId === child.gradeId);
          return campusOk && gradeOk;
        });
        if (targetedChildren.length === 0) return null;

        return {
          ...ann,
          campusName: ann.campusId ? campusesById.get(ann.campusId)?.name ?? 'Campus' : 'All Campuses',
          targetGradeName: ann.targetGradeId
            ? gradesById.get(ann.targetGradeId)?.name ?? 'Grade'
            : 'All Grades',
          childrenStatus: targetedChildren.map((child) => {
            const ack = ackMap.get(`${ann.id}:${child.studentId}`) ?? null;
            return {
              studentId: child.studentId,
              studentName: child.fullName,
              acknowledged: Boolean(ack),
              consentGranted: ack?.consentGranted ?? null,
              signedByName: ack?.signedByName ?? null,
              acknowledgedAt: ack?.acknowledgedAt ?? null,
            };
          }),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    return { announcements };
  }

  public acknowledgeAnnouncement(
    ctx: AuthzContext,
    announcementId: string,
    input: AcknowledgeAnnouncementInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const actor = resolveParentActor(ctx, this.repo.getDb());
    verifyGuardianLink(this.repo.getDb(), {
      schoolId: actor.schoolId,
      organizationId: actor.organizationId,
      parentUserId: actor.userId,
      studentId: input.studentId,
    });

    const ann = this.repo.findAnnouncementById(actor.schoolId, announcementId);
    if (!ann) {
      throw new ApiError(404, 'ANNOUNCEMENT_NOT_FOUND', 'School circular or announcement not found.');
    }
    const student = this.repo.findStudentInSchool(actor.schoolId, input.studentId)!;
    const gradeId = this.resolveStudentGradeId(actor.schoolId, student.id, student.gradeLevel);
    if (ann.campusId !== null && ann.campusId !== student.campusId) {
      throw new ApiError(
        403,
        'ANNOUNCEMENT_NOT_TARGETED',
        'This announcement is scoped to a different campus.'
      );
    }
    if (ann.targetGradeId !== null && ann.targetGradeId !== gradeId) {
      throw new ApiError(
        403,
        'ANNOUNCEMENT_NOT_TARGETED',
        'This announcement is scoped to a different grade.'
      );
    }

    const now = new Date().toISOString();
    const ack = this.repo.upsertAnnouncementAcknowledgment({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      announcementId: ann.id,
      parentUserId: actor.userId,
      studentId: student.id,
      consentGranted: input.consentGranted ?? null,
      signedByName: input.signedByName.trim(),
      acknowledgedAt: now,
    });

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      actorUserId: actor.userId,
      action: 'parent.announcement_acknowledged',
      entityType: 'announcement_acknowledgment',
      entityId: ack.id,
      metadata: {
        announcementId: ann.id,
        studentId: student.id,
        consentGranted: ack.consentGranted,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'AnnouncementAcknowledged',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: actor.userId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      payload: {
        announcementId: ann.id,
        studentId: student.id,
        consentGranted: ack.consentGranted,
      },
    });

    return { acknowledgment: ack };
  }

  public listAdminAnnouncements(ctx: AuthzContext) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const db = this.repo.getDb();
    const campusesById = new Map(db.tables.campuses.map((c) => [c.id, c]));
    const gradesById = new Map(db.tables.gradeLevels.map((g) => [g.id, g]));

    const items = this.repo
      .listAnnouncementsForSchool(scope.schoolId)
      .filter((ann) => {
        if (scope.allowedCampusIds && ann.campusId !== null) {
          return scope.allowedCampusIds.includes(ann.campusId);
        }
        return true;
      })
      .map((ann) => {
        const acks = this.repo.listAcknowledgmentsForAnnouncement(scope.schoolId, ann.id);
        return {
          ...ann,
          campusName: ann.campusId ? campusesById.get(ann.campusId)?.name ?? 'Campus' : 'All Campuses',
          targetGradeName: ann.targetGradeId
            ? gradesById.get(ann.targetGradeId)?.name ?? 'Grade'
            : 'All Grades',
          acknowledgmentCount: acks.length,
          consentGrantedCount: acks.filter((a) => a.consentGranted === true).length,
          consentDeclinedCount: acks.filter((a) => a.consentGranted === false).length,
        };
      });

    return { announcements: items };
  }

  public createAdminAnnouncement(
    ctx: AuthzContext,
    input: CreateAnnouncementInput,
    meta: { requestId: string; ip: string | null; userAgent: string | null }
  ) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const db = this.repo.getDb();

    let effectiveCampusId = input.campusId ?? null;
    if (scope.roleTier === 'campus_admin') {
      if (!effectiveCampusId) {
        effectiveCampusId = scope.allowedCampusIds?.[0] ?? null;
      }
      assertCampusAccess(scope, effectiveCampusId);
    }

    if (
      effectiveCampusId &&
      !db.tables.campuses.some(
        (c) => c.id === effectiveCampusId && c.schoolId === scope.schoolId && c.deletedAt === null
      )
    ) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Target campus not found in this school.');
    }

    if (
      input.targetGradeId &&
      !db.tables.gradeLevels.some(
        (g) => g.id === input.targetGradeId && g.schoolId === scope.schoolId && g.deletedAt === null
      )
    ) {
      throw new ApiError(404, 'GRADE_LEVEL_NOT_FOUND', 'Target grade level not found in this school.');
    }

    const now = new Date().toISOString();
    const announcement = this.repo.insertAnnouncement({
      id: generateUuid(),
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: effectiveCampusId,
      targetGradeId: input.targetGradeId ?? null,
      title: input.title.trim(),
      body: input.body.trim(),
      category: input.category,
      requiresAcknowledgment: input.requiresAcknowledgment,
      consentDeadline: input.consentDeadline ?? null,
      publishedBy: scope.userId,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: effectiveCampusId,
      actorUserId: scope.userId,
      action: 'admin.announcement_published',
      entityType: 'announcement',
      entityId: announcement.id,
      metadata: {
        category: announcement.category,
        requiresAcknowledgment: announcement.requiresAcknowledgment,
        campusId: effectiveCampusId,
        targetGradeId: announcement.targetGradeId,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    this.events.emit({
      name: 'AnnouncementPublished',
      occurredAt: now,
      requestId: meta.requestId,
      actorUserId: scope.userId,
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: effectiveCampusId,
      payload: {
        announcementId: announcement.id,
        category: announcement.category,
      },
    });

    return { announcement };
  }

  public getAnnouncementAcknowledgments(ctx: AuthzContext, announcementId: string) {
    const scope = resolveStaffScope(ctx, ['school_admin', 'campus_admin']);
    const ann = this.repo.findAnnouncementById(scope.schoolId, announcementId);
    if (!ann) {
      throw new ApiError(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.');
    }
    if (scope.roleTier === 'campus_admin' && ann.campusId !== null) {
      assertCampusAccess(scope, ann.campusId);
    }

    const db = this.repo.getDb();
    const acks = this.repo.listAcknowledgmentsForAnnouncement(scope.schoolId, ann.id);
    const ackedStudentIds = new Set(acks.map((a) => a.studentId));

    const targetedStudents = db.tables.students.filter((s) => {
      if (s.schoolId !== scope.schoolId || s.deletedAt !== null || s.status !== 'ACTIVE') {
        return false;
      }
      if (ann.campusId !== null && s.campusId !== ann.campusId) return false;
      if (scope.allowedCampusIds && !scope.allowedCampusIds.includes(s.campusId)) return false;
      if (ann.targetGradeId !== null) {
        const gradeId = this.resolveStudentGradeId(scope.schoolId, s.id, s.gradeLevel);
        if (gradeId !== ann.targetGradeId) return false;
      }
      return true;
    });

    const missingStudents = targetedStudents
      .filter((s) => !ackedStudentIds.has(s.id))
      .map((s) => ({
        studentId: s.id,
        studentName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
        admissionNumber: s.admissionNumber,
        gradeLevel: s.gradeLevel,
      }));

    const hydratedAcks = acks.map((ack) => {
      const stu = this.repo.findStudentInSchool(scope.schoolId, ack.studentId);
      const parent = this.repo.findUserById(ack.parentUserId);
      return {
        ...ack,
        studentName: stu
          ? [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ')
          : 'Student',
        admissionNumber: stu?.admissionNumber ?? '',
        parentName: parent?.fullName ?? 'Parent',
      };
    });

    return {
      announcement: ann,
      totals: {
        targetedStudents: targetedStudents.length,
        acknowledgedStudents: ackedStudentIds.size,
        pendingStudents: missingStudents.length,
        consentGranted: acks.filter((a) => a.consentGranted === true).length,
        consentDeclined: acks.filter((a) => a.consentGranted === false).length,
      },
      acknowledgments: hydratedAcks,
      missingStudents,
    };
  }

  public runWeeklyDigestAdmin(ctx: AuthzContext, forceIgnoreQuietHours = false) {
    const scope = resolveStaffScope(ctx, ['school_admin']);
    return this.worker.runWeeklyFamilyDigestForSchool(scope.schoolId, {
      now: new Date(),
      forceIgnoreQuietHours,
    });
  }

  public listParentNotifications(ctx: AuthzContext) {
    const { schoolId } = requireSchoolContext(ctx);
    return {
      notifications: this.repo.listNotificationLogsForRecipient(schoolId, ctx.userId),
    };
  }
}
