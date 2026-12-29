import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import type { Gender, GuardianRelationship, StudentRecord } from '../students/index.ts';
import { AdmissionsRepository } from './admissions.repository.ts';
import type {
  ApplicantDocumentRecord,
  ApplicantDocumentType,
  ApplicantGuardianRecord,
  ApplicantRecord,
  ApplicantStatus,
  ApplicantSummaryStats,
  ApplicantWithDetails,
  ApplicantWorkflowAction,
  ApplicantWorkflowEvent,
  ApplicationSource,
  BoardingPreference,
  BulkInterviewAssignmentMode,
  BulkInterviewDistribution,
  BulkScheduleInterviewResult,
  BulkScheduleInterviewSkipped,
  IntakeTerm,
  InterviewFacilitatorOption,
  InterviewFacilitatorRef,
  MealPlanPreference,
} from './admissions.types.ts';

function computeInterviewSlot(
  interviewDate: string | null | undefined,
  startTime: string | null | undefined,
  slotDurationMinutes: number | null | undefined,
  slotIndex: number
): string | null {
  const datePart = interviewDate?.trim();
  if (!datePart) return null;
  const timePart = startTime?.trim();
  if (!timePart) return datePart;
  if (!slotDurationMinutes || slotIndex <= 0) {
    return `${datePart}T${timePart}`;
  }
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  const baseMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  const slotDate = new Date(baseMs + slotIndex * slotDurationMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${slotDate.getUTCFullYear()}-${pad(slotDate.getUTCMonth() + 1)}-${pad(
    slotDate.getUTCDate()
  )}T${pad(slotDate.getUTCHours())}:${pad(slotDate.getUTCMinutes())}`;
}

function normalizeApplicantFacilitators(row: ApplicantRecord): InterviewFacilitatorRef[] {
  if (Array.isArray(row.interviewFacilitators) && row.interviewFacilitators.length > 0) {
    return row.interviewFacilitators;
  }
  if (row.interviewFacilitatorId && row.interviewFacilitatorName) {
    return [
      {
        id: row.interviewFacilitatorId,
        fullName: row.interviewFacilitatorName,
        roleLabel: row.interviewFacilitatorRole ?? 'Facilitator',
      },
    ];
  }
  return [];
}

function compareGradeLevels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function matchEligibleRoleLabel(roleKey: string, roleName?: string): string | null {
  const key = roleKey.trim().toLowerCase();
  const name = (roleName ?? '').trim().toLowerCase();
  if (key === 'school_admin' || name === 'school admin' || name === 'school administrator') {
    return 'School Admin';
  }
  if (key === 'campus_admin' || name === 'campus admin' || name === 'campus administrator') {
    return 'Campus Admin';
  }
  if (key === 'teacher' || name === 'teacher') {
    return 'Teacher';
  }
  const combined = `${key} ${name}`;
  if (
    combined.includes('office_secretary') ||
    combined.includes('office secretary') ||
    combined.includes('administrative_assistant') ||
    combined.includes('administrative assistant') ||
    combined.includes('admin assistant') ||
    /\bsecretary\b/.test(combined)
  ) {
    return 'Office Secretary / Administrative Assistant';
  }
  return null;
}

function matchEligibleDesignationLabel(designation: string | null | undefined): string | null {
  const text = (designation ?? '').trim();
  if (!text) return null;
  if (/\b(school admin|school administrator|deputy principal|principal)\b/i.test(text)) {
    return 'School Admin';
  }
  if (/\b(campus admin|campus administrator)\b/i.test(text)) {
    return 'Campus Admin';
  }
  if (/\b(office secretary|administrative assistant|admin assistant|secretary)\b/i.test(text)) {
    return 'Office Secretary / Administrative Assistant';
  }
  if (/\b(teacher|educator|tutor|hod|head of)\b/i.test(text)) {
    return 'Teacher';
  }
  return null;
}

export interface ApplicantGuardianInput {
  fullName: string;
  phone: string;
  email?: string;
  occupation?: string | null;
  nationalId?: string | null;
  address?: string | null;
  relationship: GuardianRelationship;
  isPrimary?: boolean;
  isEmergencyContact?: boolean;
}

export interface ApplicantDocumentInput {
  type: ApplicantDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

const MAX_APPLICANT_DOCUMENTS = 12;

export interface ListApplicantsInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  search?: string;
  status?: ApplicantStatus;
  campusId?: string;
  gradeLevel?: string;
  source?: ApplicationSource;
  limit: number;
  offset: number;
}

export interface CreateApplicantInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  data: {
    campusId?: string;
    alternateCampusId?: string | null;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    dateOfBirth: string;
    gender: Gender;
    targetGradeLevel: string;
    preferredStream?: string | null;
    academicYearId?: string | null;
    intakeYear?: string | null;
    intakeTerm?: IntakeTerm | null;
    boardingPreference?: BoardingPreference | null;
    previousSchool?: string | null;
    previousGradeCompleted?: string | null;
    reasonForTransfer?: string | null;
    transportRequired?: boolean | null;
    mealPlanPreference?: MealPlanPreference | null;
    coCurricularInterests?: string | null;
    nationalNemisUpi?: string | null;
    nationality?: string | null;
    placeOfBirth?: string | null;
    birthCertificateNumber?: string | null;
    religion?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    languagesSpoken?: string | null;
    bloodGroup?: string | null;
    allergies?: string | null;
    specialNeeds?: string | null;
    medicalNotes?: string | null;
    source?: ApplicationSource;
    notes?: string | null;
    guardian?: ApplicantGuardianInput;
    guardians?: ApplicantGuardianInput[];
    documents?: ApplicantDocumentInput[];
  };
  applicantUserId?: string | null;
  allowUnrestrictedSchoolTarget?: boolean;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface UpdateApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  patch: {
    firstName?: string;
    middleName?: string | null;
    lastName?: string;
    dateOfBirth?: string;
    gender?: Gender;
    targetGradeLevel?: string;
    preferredStream?: string | null;
    academicYearId?: string | null;
    alternateCampusId?: string | null;
    intakeYear?: string | null;
    intakeTerm?: IntakeTerm | null;
    boardingPreference?: BoardingPreference | null;
    previousSchool?: string | null;
    previousGradeCompleted?: string | null;
    reasonForTransfer?: string | null;
    transportRequired?: boolean | null;
    mealPlanPreference?: MealPlanPreference | null;
    coCurricularInterests?: string | null;
    nationalNemisUpi?: string | null;
    nationality?: string | null;
    placeOfBirth?: string | null;
    birthCertificateNumber?: string | null;
    religion?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    languagesSpoken?: string | null;
    bloodGroup?: string | null;
    allergies?: string | null;
    specialNeeds?: string | null;
    medicalNotes?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export type TransitionAction =
  | 'START_REVIEW'
  | 'SCHEDULE_INTERVIEW'
  | 'RECOMMEND'
  | 'WAITLIST'
  | 'APPROVE'
  | 'REJECT'
  | 'WITHDRAW'
  | 'REOPEN'
  | 'ADD_NOTE';

export interface TransitionApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  action: TransitionAction;
  comment?: string | null;
  interviewDate?: string | null;
  interviewLocation?: string | null;
  interviewFacilitatorId?: string | null;
  interviewFacilitatorIds?: string[] | null;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface BulkScheduleInterviewInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  applicantIds: string[];
  interviewFacilitatorIds: string[];
  interviewDate?: string | null;
  startTime?: string | null;
  slotDurationMinutes?: number | null;
  interviewLocation: string;
  mode: BulkInterviewAssignmentMode;
  distribution: BulkInterviewDistribution;
  comment?: string | null;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface EnrollApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  admissionNumber?: string;
  campusId?: string;
  gradeLevel: string;
  stream: string;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

const ALLOWED_FROM_STATUS: Record<Exclude<TransitionAction, 'ADD_NOTE'>, ApplicantStatus[]> = {
  START_REVIEW: ['SUBMITTED', 'WAITLISTED'],
  SCHEDULE_INTERVIEW: ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED', 'INTERVIEW_SCHEDULED'],
  RECOMMEND: ['UNDER_REVIEW', 'INTERVIEW_SCHEDULED'],
  WAITLIST: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED'],
  APPROVE: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED'],
  REJECT: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED', 'APPROVED'],
  WITHDRAW: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED', 'APPROVED'],
  REOPEN: ['REJECTED', 'WITHDRAWN', 'WAITLISTED'],
};

const ACTION_TO_STATUS: Record<Exclude<TransitionAction, 'ADD_NOTE' | 'RECOMMEND'>, ApplicantStatus> = {
  START_REVIEW: 'UNDER_REVIEW',
  SCHEDULE_INTERVIEW: 'INTERVIEW_SCHEDULED',
  WAITLIST: 'WAITLISTED',
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  WITHDRAW: 'WITHDRAWN',
  REOPEN: 'UNDER_REVIEW',
};

const ACTION_TO_WORKFLOW_EVENT: Record<TransitionAction, ApplicantWorkflowAction> = {
  START_REVIEW: 'STARTED_REVIEW',
  SCHEDULE_INTERVIEW: 'SCHEDULED_INTERVIEW',
  RECOMMEND: 'RECOMMENDED',
  WAITLIST: 'WAITLISTED',
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  WITHDRAW: 'WITHDRAWN',
  REOPEN: 'REOPENED',
  ADD_NOTE: 'NOTE_ADDED',
};

export class AdmissionsService {
  private readonly repo: AdmissionsRepository;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {
    this.repo = new AdmissionsRepository(db);
  }

  private lookupActor(actorUserId: string): { fullName: string | null; email: string | null } {
    const user = this.db.tables.users.find((u) => u.id === actorUserId && u.deletedAt === null);
    return {
      fullName: user?.fullName ?? null,
      email: user?.email ?? null,
    };
  }

  private buildMaps(organizationId: string, schoolId: string) {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    const campuses = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectCampuses().filter((c) => c.schoolId === schoolId)
    );
    const campusNameById = new Map(campuses.map((c) => [c.id, c.name]));
    const yearNameById = new Map(
      this.db.tables.academicYears
        .filter((y) => y.schoolId === schoolId && y.organizationId === organizationId)
        .map((y) => [y.id, y.name])
    );
    return { school, campusNameById, yearNameById };
  }

  public listInterviewFacilitators(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    campusId?: string;
    search?: string;
  }): InterviewFacilitatorOption[] {
    const maps = this.buildMaps(input.organizationId, input.schoolId);
    const roleById = new Map(this.db.tables.roles.map((r) => [r.id, r]));

    // Collect active school memberships and their eligible roles + campus IDs
    const memberships = this.db.tables.schoolMemberships.filter(
      (m) =>
        m.organizationId === input.organizationId &&
        m.schoolId === input.schoolId &&
        m.status === 'ACTIVE' &&
        m.deletedAt === null
    );
    const memberInfoByUserId = new Map<
      string,
      {
        scope: 'SCHOOL' | 'CAMPUS';
        campusIds: string[];
        eligibleRoleLabel: string | null;
      }
    >();
    for (const m of memberships) {
      const assignedRoles = this.db.tables.membershipRoles
        .filter((mr) => mr.schoolMembershipId === m.id)
        .map((mr) => roleById.get(mr.roleId))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
      let eligibleRoleLabel: string | null = null;
      for (const role of assignedRoles) {
        const matched = matchEligibleRoleLabel(role.key, role.name);
        if (matched) {
          eligibleRoleLabel = matched;
          break;
        }
      }
      const campusIds = this.db.tables.campusMemberships
        .filter((cm) => cm.schoolMembershipId === m.id && cm.deletedAt === null)
        .map((cm) => cm.campusId);
      memberInfoByUserId.set(m.userId, {
        scope: m.scope,
        campusIds,
        eligibleRoleLabel,
      });
    }

    const teacherStaffIds = new Set(
      this.db.tables.teacherAssignments
        .filter(
          (a) =>
            a.organizationId === input.organizationId &&
            a.schoolId === input.schoolId &&
            a.deletedAt === null
        )
        .map((a) => a.staffId)
    );

    const campusVisible = (
      campusId: string | null,
      isSchoolWide: boolean,
      extraCampusIds: string[] = []
    ): boolean => {
      if (isSchoolWide) return true;
      const candidateIds = campusId ? [campusId, ...extraCampusIds] : extraCampusIds;
      if (input.allowedCampusIds) {
        if (!candidateIds.some((id) => input.allowedCampusIds!.includes(id))) {
          return false;
        }
      }
      if (input.campusId) {
        if (!candidateIds.includes(input.campusId)) {
          return false;
        }
      }
      return true;
    };

    const results: InterviewFacilitatorOption[] = [];
    const seenUserIds = new Set<string>();

    // 1. Active staff profiles
    const staffRows = this.db.tables.staffProfiles.filter(
      (s) =>
        s.organizationId === input.organizationId &&
        s.schoolId === input.schoolId &&
        s.deletedAt === null &&
        s.status === 'ACTIVE'
    );
    for (const s of staffRows) {
      const memberInfo = s.userId ? memberInfoByUserId.get(s.userId) : undefined;
      const roleLabel =
        memberInfo?.eligibleRoleLabel ??
        matchEligibleDesignationLabel(s.designation) ??
        (teacherStaffIds.has(s.id) ? 'Teacher' : null);
      if (!roleLabel) continue;

      const isSchoolWide =
        roleLabel === 'School Admin' && memberInfo?.scope === 'SCHOOL';
      if (!campusVisible(s.campusId, isSchoolWide, memberInfo?.campusIds ?? [])) {
        continue;
      }

      if (s.userId) seenUserIds.add(s.userId);
      results.push({
        id: s.id,
        staffId: s.id,
        userId: s.userId,
        fullName: s.fullName,
        email: s.email,
        roleLabel,
        designation: s.designation || null,
        campusId: s.campusId,
        campusName: maps.campusNameById.get(s.campusId) ?? null,
      });
    }

    // 2. Active school/campus members with eligible roles who do not have a staff profile yet
    for (const [userId, memberInfo] of memberInfoByUserId.entries()) {
      if (seenUserIds.has(userId) || !memberInfo.eligibleRoleLabel) continue;
      const user = this.db.tables.users.find(
        (u) => u.id === userId && u.deletedAt === null && u.status === 'ACTIVE'
      );
      if (!user) continue;

      const isSchoolWide = memberInfo.scope === 'SCHOOL';
      const primaryCampusId = memberInfo.campusIds[0] ?? null;
      if (!campusVisible(primaryCampusId, isSchoolWide, memberInfo.campusIds)) {
        continue;
      }

      seenUserIds.add(userId);
      results.push({
        id: `user:${user.id}`,
        staffId: null,
        userId: user.id,
        fullName: user.fullName || user.email,
        email: user.email,
        roleLabel: memberInfo.eligibleRoleLabel,
        designation: null,
        campusId: isSchoolWide ? null : primaryCampusId,
        campusName: isSchoolWide
          ? 'All branches'
          : primaryCampusId
            ? (maps.campusNameById.get(primaryCampusId) ?? null)
            : null,
      });
    }

    // Compute active scheduled interview workload per facilitator within caller's scope
    const scheduledCountByFacilitatorId = new Map<string, number>();
    const scheduledApplicants = this.repo
      .findAllBySchool(input.organizationId, input.schoolId)
      .filter(
        (a) =>
          a.status === 'INTERVIEW_SCHEDULED' &&
          (input.allowedCampusIds === null || input.allowedCampusIds.includes(a.campusId))
      );
    for (const app of scheduledApplicants) {
      const refs = normalizeApplicantFacilitators(app);
      const uniqueIds = new Set(refs.map((r) => r.id));
      for (const id of uniqueIds) {
        scheduledCountByFacilitatorId.set(id, (scheduledCountByFacilitatorId.get(id) ?? 0) + 1);
      }
    }

    const withCounts = results.map((item) => ({
      ...item,
      assignedInterviewCount: scheduledCountByFacilitatorId.get(item.id) ?? 0,
    }));

    const q = (input.search ?? '').trim().toLowerCase();
    const filtered = q
      ? withCounts.filter(
          (item) =>
            item.fullName.toLowerCase().includes(q) ||
            item.email.toLowerCase().includes(q) ||
            item.roleLabel.toLowerCase().includes(q) ||
            (item.designation ?? '').toLowerCase().includes(q) ||
            (item.campusName ?? '').toLowerCase().includes(q)
        )
      : withCounts;

    return filtered.sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  private resolveEligibleFacilitators(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    rawIds: string[]
  ): InterviewFacilitatorRef[] {
    const uniqueIds = Array.from(new Set(rawIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Please select at least one interview facilitator.'
      );
    }
    const eligible = this.listInterviewFacilitators({
      organizationId,
      schoolId,
      allowedCampusIds,
    });
    const eligibleById = new Map(eligible.map((f) => [f.id, f]));
    const matchedFacilitators: InterviewFacilitatorRef[] = [];
    for (const facilitatorId of uniqueIds) {
      const match = eligibleById.get(facilitatorId);
      if (!match) {
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          'All facilitators must be active Teachers, Campus Admins, Office Secretaries / Administrative Assistants, or School Admins in this school.'
        );
      }
      matchedFacilitators.push({
        id: match.id,
        fullName: match.fullName,
        roleLabel: match.designation
          ? `${match.roleLabel} · ${match.designation}`
          : match.roleLabel,
      });
    }
    return matchedFacilitators;
  }

  private enrich(
    row: ApplicantRecord,
    maps: ReturnType<AdmissionsService['buildMaps']>
  ): ApplicantWithDetails {
    const linkedUser = row.applicantUserId
      ? this.db.tables.users.find((u) => u.id === row.applicantUserId && u.deletedAt === null)
      : undefined;
    const normalizedFacilitators: InterviewFacilitatorRef[] =
      Array.isArray(row.interviewFacilitators) && row.interviewFacilitators.length > 0
        ? row.interviewFacilitators
        : row.interviewFacilitatorId && row.interviewFacilitatorName
          ? [
              {
                id: row.interviewFacilitatorId,
                fullName: row.interviewFacilitatorName,
                roleLabel: row.interviewFacilitatorRole ?? 'Facilitator',
              },
            ]
          : [];
    return {
      ...row,
      documents: row.documents ?? [],
      interviewFacilitators: normalizedFacilitators,
      schoolName: maps.school?.name,
      operatingModel: maps.school?.operatingModel,
      campusName: maps.campusNameById.get(row.campusId),
      alternateCampusName: row.alternateCampusId
        ? (maps.campusNameById.get(row.alternateCampusId) ?? null)
        : null,
      academicYearName: row.academicYearId
        ? (maps.yearNameById.get(row.academicYearId) ?? null)
        : null,
      ...(linkedUser
        ? { applicantUserEmail: linkedUser.email, applicantUserRole: linkedUser.roleKey ?? 'user' }
        : {}),
    };
  }

  private ensureSchoolMembershipRole(input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    userId: string;
    assignRoleKey: string;
    replaceRoleKey?: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { replaced: boolean } {
    const userRow = this.db.tables.users.find((u) => u.id === input.userId && u.deletedAt === null);
    if (!userRow) return { replaced: false };
    const now = new Date().toISOString();

    let schoolMembership = this.db.tables.schoolMemberships.find(
      (m) =>
        m.organizationId === input.organizationId &&
        m.schoolId === input.schoolId &&
        m.userId === input.userId &&
        m.deletedAt === null
    );
    if (!schoolMembership) {
      schoolMembership = this.db.insertSchoolMembership({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        userId: input.userId,
        scope: 'CAMPUS',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }

    const hasCampusLink = this.db.tables.campusMemberships.some(
      (cm) =>
        cm.schoolMembershipId === schoolMembership!.id &&
        cm.campusId === input.campusId &&
        cm.deletedAt === null
    );
    if (!hasCampusLink) {
      this.db.insertCampusMembership({
        id: generateUuid(),
        schoolMembershipId: schoolMembership.id,
        campusId: input.campusId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        createdAt: now,
        deletedAt: null,
      });
    }

    const assignRole =
      this.db.tables.roles.find(
        (r) => r.key === input.assignRoleKey && r.organizationId === input.organizationId
      ) ??
      this.db.tables.roles.find((r) => r.key === input.assignRoleKey && r.organizationId == null);

    const replaceRole = input.replaceRoleKey
      ? (this.db.tables.roles.find(
          (r) => r.key === input.replaceRoleKey && r.organizationId === input.organizationId
        ) ??
        this.db.tables.roles.find(
          (r) => r.key === input.replaceRoleKey && r.organizationId == null
        ))
      : null;

    let replaced = false;
    if (replaceRole) {
      const removed = this.db.deleteMembershipRole(schoolMembership.id, replaceRole.id);
      if (removed) replaced = true;
    }

    if (assignRole) {
      const alreadyHas = this.db.tables.membershipRoles.some(
        (mr) => mr.schoolMembershipId === schoolMembership!.id && mr.roleId === assignRole.id
      );
      const existingRoleIds = this.db.tables.membershipRoles
        .filter((mr) => mr.schoolMembershipId === schoolMembership!.id)
        .map((mr) => mr.roleId);
      const hasHigherRole =
        input.assignRoleKey === 'user' &&
        existingRoleIds.some((rid) => {
          const r = this.db.tables.roles.find((x) => x.id === rid);
          return r && r.key !== 'user' && r.key !== 'student';
        });
      if (!alreadyHas && !hasHigherRole) {
        this.db.insertMembershipRole({
          id: generateUuid(),
          schoolMembershipId: schoolMembership.id,
          roleId: assignRole.id,
          grantedBy: input.actorUserId,
          grantedAt: now,
        });
      }
    }

    return { replaced };
  }

  public listAdmissionSchools(): Array<{
    id: string;
    organizationId: string;
    organizationName: string;
    name: string;
    code: string;
    operatingModel: string;
    county: string | null;
    subCounty: string | null;
    campuses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  }> {
    const orgNameById = new Map(
      this.db.tables.organizations
        .filter((o) => o.deletedAt === null && o.status === 'ACTIVE')
        .map((o) => [o.id, o.name])
    );
    return this.db.tables.schools
      .filter((s) => s.deletedAt === null && s.status === 'ACTIVE' && orgNameById.has(s.organizationId))
      .map((s) => ({
        id: s.id,
        organizationId: s.organizationId,
        organizationName: orgNameById.get(s.organizationId) ?? 'Organization',
        name: s.name,
        code: s.code,
        operatingModel: s.operatingModel,
        county: s.county ?? null,
        subCounty: s.subCounty ?? null,
        campuses: this.db.tables.campuses
          .filter((c) => c.schoolId === s.id && c.deletedAt === null && c.status === 'ACTIVE')
          .map((c) => ({
            id: c.id,
            name: c.name,
            code: c.code,
            isDefault: c.isDefault,
          })),
      }))
      .filter((s) => s.campuses.length > 0)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public listMyApplications(userId: string): ApplicantWithDetails[] {
    const rows = this.repo.findByApplicantUserId(userId);
    const cache = new Map<string, ReturnType<AdmissionsService['buildMaps']>>();
    return rows.map((row) => {
      const key = `${row.organizationId}:${row.schoolId}`;
      let maps = cache.get(key);
      if (!maps) {
        maps = this.buildMaps(row.organizationId, row.schoolId);
        cache.set(key, maps);
      }
      return this.enrich(row, maps);
    });
  }

  public getMyApplication(userId: string, applicantId: string): {
    applicant: ApplicantWithDetails;
    workflow: ApplicantWorkflowEvent[];
  } {
    const row = this.repo.findById(applicantId);
    if (!row || row.applicantUserId !== userId) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Application not found.');
    }
    const maps = this.buildMaps(row.organizationId, row.schoolId);
    return {
      applicant: this.enrich(row, maps),
      workflow: this.repo.listWorkflowEvents(row.organizationId, row.schoolId, row.id),
    };
  }

  public createSelfApplication(input: {
    schoolId: string;
    data: CreateApplicantInput['data'];
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const school = this.organizations.getSchoolById(input.schoolId);
    if (!school || school.status !== 'ACTIVE') {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'Selected school is not available for applications.');
    }
    return this.createApplicant({
      organizationId: school.organizationId,
      schoolId: school.id,
      allowedCampusIds: null,
      data: {
        ...input.data,
        source: input.data.source ?? 'ONLINE',
      },
      applicantUserId: input.actorUserId,
      allowUnrestrictedSchoolTarget: true,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }

  private resolveTargetCampus(
    organizationId: string,
    schoolId: string,
    requestedCampusId: string | undefined,
    allowedCampusIds: string[] | null,
    options?: { allowUnrestrictedSchoolTarget?: boolean }
  ): string {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }
    const campuses = this.organizations.listCampusesBySchool(organizationId, schoolId);
    if (campuses.length === 0) {
      throw new ApiError(409, 'NO_ACTIVE_CAMPUS', 'School has no active campuses.');
    }

    if (school.operatingModel === 'STANDALONE') {
      const defaultCampus = campuses.find((c) => c.isDefault) ?? campuses[0];
      if (requestedCampusId && requestedCampusId !== defaultCampus.id) {
        throw new ApiError(
          400,
          'STANDALONE_SCHOOL',
          'Standalone schools accept applications only under their default campus.'
        );
      }
      if (
        !options?.allowUnrestrictedSchoolTarget &&
        allowedCampusIds !== null &&
        !allowedCampusIds.includes(defaultCampus.id)
      ) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to this campus.');
      }
      return defaultCampus.id;
    }

    if (requestedCampusId) {
      const target = campuses.find((c) => c.id === requestedCampusId);
      if (!target) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Selected branch does not belong to this school.');
      }
      if (
        !options?.allowUnrestrictedSchoolTarget &&
        allowedCampusIds !== null &&
        !allowedCampusIds.includes(target.id)
      ) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to the selected branch.');
      }
      return target.id;
    }

    const candidates =
      allowedCampusIds !== null
        ? campuses.filter((c) => allowedCampusIds.includes(c.id))
        : campuses;
    if (candidates.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized branch available in your scope.');
    }
    return (candidates.find((c) => c.isDefault) ?? candidates[0]).id;
  }

  public getApplicantById(applicantId: string): ApplicantRecord | null {
    return this.repo.findById(applicantId);
  }

  public getApplicantScoped(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ): ApplicantWithDetails | null {
    const row = this.repo
      .findAllBySchool(organizationId, schoolId)
      .find((a) => a.id === applicantId);
    if (!row) return null;
    if (allowedCampusIds !== null && !allowedCampusIds.includes(row.campusId)) {
      return null;
    }
    return this.enrich(row, this.buildMaps(organizationId, schoolId));
  }

  public listWorkflowEvents(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ): ApplicantWorkflowEvent[] {
    const existing = this.getApplicantScoped(organizationId, schoolId, allowedCampusIds, applicantId);
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    return this.repo.listWorkflowEvents(organizationId, schoolId, applicantId);
  }

  public listApplicants(input: ListApplicantsInput): {
    items: ApplicantWithDetails[];
    total: number;
    stats: ApplicantSummaryStats;
    gradeLevels: string[];
  } {
    const allInSchool = this.repo
      .findAllBySchool(input.organizationId, input.schoolId)
      .filter((a) => input.allowedCampusIds === null || input.allowedCampusIds.includes(a.campusId));

    const stats: ApplicantSummaryStats = {
      total: allInSchool.length,
      submitted: allInSchool.filter((a) => a.status === 'SUBMITTED').length,
      underReview: allInSchool.filter((a) => a.status === 'UNDER_REVIEW').length,
      interviewScheduled: allInSchool.filter((a) => a.status === 'INTERVIEW_SCHEDULED').length,
      waitlisted: allInSchool.filter((a) => a.status === 'WAITLISTED').length,
      approved: allInSchool.filter((a) => a.status === 'APPROVED').length,
      rejected: allInSchool.filter((a) => a.status === 'REJECTED').length,
      withdrawn: allInSchool.filter((a) => a.status === 'WITHDRAWN').length,
      enrolled: allInSchool.filter((a) => a.status === 'ENROLLED').length,
    };

    const gradeLevelMap = new Map<string, string>();
    for (const a of allInSchool) {
      const trimmed = a.targetGradeLevel.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!gradeLevelMap.has(key)) gradeLevelMap.set(key, trimmed);
    }
    const gradeLevels = Array.from(gradeLevelMap.values()).sort(compareGradeLevels);

    let filtered = allInSchool;
    if (input.status) {
      filtered = filtered.filter((a) => a.status === input.status);
    }
    if (input.campusId) {
      filtered = filtered.filter((a) => a.campusId === input.campusId);
    }
    if (input.gradeLevel) {
      const target = input.gradeLevel.trim().toLowerCase();
      filtered = filtered.filter((a) => a.targetGradeLevel.trim().toLowerCase() === target);
    }
    if (input.source) {
      filtered = filtered.filter((a) => a.source === input.source);
    }
    if (input.search) {
      const q = input.search.trim().toLowerCase();
      filtered = filtered.filter((a) => {
        const fullName = [a.firstName, a.middleName, a.lastName].filter(Boolean).join(' ').toLowerCase();
        const guardianHit = a.guardians.some(
          (g) => g.fullName.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q)
        );
        return (
          a.applicationNumber.toLowerCase().includes(q) ||
          fullName.includes(q) ||
          a.targetGradeLevel.toLowerCase().includes(q) ||
          (a.previousSchool ?? '').toLowerCase().includes(q) ||
          (a.nationalNemisUpi ?? '').toLowerCase().includes(q) ||
          guardianHit
        );
      });
    }

    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const maps = this.buildMaps(input.organizationId, input.schoolId);
    const total = filtered.length;
    const items = filtered
      .slice(input.offset, input.offset + input.limit)
      .map((a) => this.enrich(a, maps));

    return { items, total, stats, gradeLevels };
  }

  public createApplicant(input: CreateApplicantInput): ApplicantWithDetails {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }

    const campusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds,
      input.allowUnrestrictedSchoolTarget
        ? { allowUnrestrictedSchoolTarget: true }
        : undefined
    );

    let alternateCampusId: string | null = null;
    if (school.operatingModel === 'MULTI_CAMPUS' && input.data.alternateCampusId) {
      if (input.data.alternateCampusId === campusId) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Alternate branch must differ from target branch.');
      }
      const altMatch = this.organizations
        .listCampusesBySchool(input.organizationId, input.schoolId)
        .find((c) => c.id === input.data.alternateCampusId);
      if (!altMatch) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Alternate branch does not belong to this school.');
      }
      alternateCampusId = altMatch.id;
    }

    const rawGuardians: ApplicantGuardianInput[] =
      input.data.guardians && input.data.guardians.length > 0
        ? input.data.guardians
        : input.data.guardian
          ? [input.data.guardian]
          : [];
    const guardians: ApplicantGuardianRecord[] = rawGuardians.slice(0, 6).map((g) => {
      const normalizedPhone = assertValidMpesaPhone(g.phone).e164;
      return {
        id: generateUuid(),
        fullName: g.fullName.trim(),
        phone: normalizedPhone,
        email: g.email?.trim().toLowerCase() || null,
        occupation: g.occupation?.trim() || null,
        nationalId: g.nationalId?.trim() || null,
        address: g.address?.trim() || null,
        relationship: g.relationship,
        isPrimary: g.isPrimary ?? true,
        isEmergencyContact: g.isEmergencyContact ?? true,
      };
    });

    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    const actor = this.lookupActor(input.actorUserId);
    const documents: ApplicantDocumentRecord[] = (input.data.documents ?? [])
      .slice(0, MAX_APPLICANT_DOCUMENTS)
      .map((doc) => ({
        id: generateUuid(),
        type: doc.type,
        name: doc.name.trim(),
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        dataUrl: doc.dataUrl,
        uploadedAt: now,
      }));

    const created = this.db.transaction(() => {
      const applicationNumber = this.repo.nextApplicationNumber(input.schoolId, year);
      const row = this.repo.insert({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        alternateCampusId,
        applicantUserId: input.applicantUserId ?? null,
        applicationNumber,
        firstName: input.data.firstName.trim(),
        middleName: input.data.middleName?.trim() || null,
        lastName: input.data.lastName.trim(),
        dateOfBirth: input.data.dateOfBirth,
        gender: input.data.gender,
        targetGradeLevel: input.data.targetGradeLevel.trim(),
        preferredStream: input.data.preferredStream?.trim() || null,
        academicYearId: input.data.academicYearId ?? null,
        intakeYear: input.data.intakeYear?.trim() || null,
        intakeTerm: input.data.intakeTerm ?? null,
        boardingPreference: input.data.boardingPreference ?? null,
        previousSchool: input.data.previousSchool?.trim() || null,
        previousGradeCompleted: input.data.previousGradeCompleted?.trim() || null,
        reasonForTransfer: input.data.reasonForTransfer?.trim() || null,
        transportRequired: input.data.transportRequired ?? null,
        mealPlanPreference: input.data.mealPlanPreference ?? null,
        coCurricularInterests: input.data.coCurricularInterests?.trim() || null,
        nationalNemisUpi: input.data.nationalNemisUpi?.trim().toUpperCase() || null,
        nationality: input.data.nationality?.trim() || null,
        placeOfBirth: input.data.placeOfBirth?.trim() || null,
        birthCertificateNumber: input.data.birthCertificateNumber?.trim().toUpperCase() || null,
        religion: input.data.religion?.trim() || null,
        county: input.data.county?.trim() || null,
        subCounty: input.data.subCounty?.trim() || null,
        homeAddress: input.data.homeAddress?.trim() || null,
        languagesSpoken: input.data.languagesSpoken?.trim() || null,
        bloodGroup: input.data.bloodGroup?.trim().toUpperCase() || null,
        allergies: input.data.allergies?.trim() || null,
        specialNeeds: input.data.specialNeeds?.trim() || null,
        medicalNotes: input.data.medicalNotes?.trim() || null,
        documents,
        source: input.data.source ?? 'WALK_IN',
        status: 'SUBMITTED',
        interviewDate: null,
        interviewLocation: null,
        interviewFacilitatorId: null,
        interviewFacilitatorName: null,
        interviewFacilitatorRole: null,
        interviewFacilitators: [],
        recommendedByUserId: null,
        recommendedByName: null,
        recommendedAt: null,
        reviewedByUserId: null,
        reviewedByName: null,
        decisionReason: null,
        decidedAt: null,
        convertedStudentId: null,
        convertedAdmissionNumber: null,
        enrolledAt: null,
        guardians,
        createdByUserId: input.actorUserId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      if (input.applicantUserId) {
        this.ensureSchoolMembershipRole({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId,
          userId: input.applicantUserId,
          assignRoleKey: 'user',
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        applicantId: row.id,
        action: 'SUBMITTED',
        fromStatus: null,
        toStatus: 'SUBMITTED',
        comment: input.data.notes?.trim() || null,
        metadata: {
          source: row.source,
          targetGradeLevel: row.targetGradeLevel,
          documentCount: documents.length,
        },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.created',
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          targetGradeLevel: row.targetGradeLevel,
          source: row.source,
          documentCount: documents.length,
          selfSubmitted: Boolean(input.applicantUserId),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'ApplicantCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { applicantId: created.id, applicationNumber: created.applicationNumber },
    });

    return this.enrich(created, this.buildMaps(input.organizationId, input.schoolId));
  }

  public updateApplicant(input: UpdateApplicantInput): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications can no longer be edited.');
    }

    if (input.patch.alternateCampusId) {
      const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
      if (school?.operatingModel === 'STANDALONE') {
        throw new ApiError(400, 'STANDALONE_SCHOOL', 'Standalone schools do not have alternate branches.');
      }
      if (input.patch.alternateCampusId === existing.campusId) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Alternate branch must differ from target branch.');
      }
      const validAlt = this.organizations
        .listCampusesBySchool(input.organizationId, input.schoolId)
        .some((c) => c.id === input.patch.alternateCampusId);
      if (!validAlt) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Alternate branch does not belong to this school.');
      }
    }

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        ...(input.patch.firstName !== undefined ? { firstName: input.patch.firstName.trim() } : {}),
        ...(input.patch.middleName !== undefined
          ? { middleName: input.patch.middleName?.trim() || null }
          : {}),
        ...(input.patch.lastName !== undefined ? { lastName: input.patch.lastName.trim() } : {}),
        ...(input.patch.dateOfBirth !== undefined ? { dateOfBirth: input.patch.dateOfBirth } : {}),
        ...(input.patch.gender !== undefined ? { gender: input.patch.gender } : {}),
        ...(input.patch.targetGradeLevel !== undefined
          ? { targetGradeLevel: input.patch.targetGradeLevel.trim() }
          : {}),
        ...(input.patch.preferredStream !== undefined
          ? { preferredStream: input.patch.preferredStream?.trim() || null }
          : {}),
        ...(input.patch.academicYearId !== undefined
          ? { academicYearId: input.patch.academicYearId ?? null }
          : {}),
        ...(input.patch.alternateCampusId !== undefined
          ? { alternateCampusId: input.patch.alternateCampusId ?? null }
          : {}),
        ...(input.patch.intakeYear !== undefined
          ? { intakeYear: input.patch.intakeYear?.trim() || null }
          : {}),
        ...(input.patch.intakeTerm !== undefined
          ? { intakeTerm: input.patch.intakeTerm ?? null }
          : {}),
        ...(input.patch.boardingPreference !== undefined
          ? { boardingPreference: input.patch.boardingPreference ?? null }
          : {}),
        ...(input.patch.previousSchool !== undefined
          ? { previousSchool: input.patch.previousSchool?.trim() || null }
          : {}),
        ...(input.patch.previousGradeCompleted !== undefined
          ? { previousGradeCompleted: input.patch.previousGradeCompleted?.trim() || null }
          : {}),
        ...(input.patch.reasonForTransfer !== undefined
          ? { reasonForTransfer: input.patch.reasonForTransfer?.trim() || null }
          : {}),
        ...(input.patch.transportRequired !== undefined
          ? { transportRequired: input.patch.transportRequired ?? null }
          : {}),
        ...(input.patch.mealPlanPreference !== undefined
          ? { mealPlanPreference: input.patch.mealPlanPreference ?? null }
          : {}),
        ...(input.patch.coCurricularInterests !== undefined
          ? { coCurricularInterests: input.patch.coCurricularInterests?.trim() || null }
          : {}),
        ...(input.patch.nationalNemisUpi !== undefined
          ? { nationalNemisUpi: input.patch.nationalNemisUpi?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.nationality !== undefined
          ? { nationality: input.patch.nationality?.trim() || null }
          : {}),
        ...(input.patch.placeOfBirth !== undefined
          ? { placeOfBirth: input.patch.placeOfBirth?.trim() || null }
          : {}),
        ...(input.patch.birthCertificateNumber !== undefined
          ? { birthCertificateNumber: input.patch.birthCertificateNumber?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.religion !== undefined
          ? { religion: input.patch.religion?.trim() || null }
          : {}),
        ...(input.patch.county !== undefined
          ? { county: input.patch.county?.trim() || null }
          : {}),
        ...(input.patch.subCounty !== undefined
          ? { subCounty: input.patch.subCounty?.trim() || null }
          : {}),
        ...(input.patch.homeAddress !== undefined
          ? { homeAddress: input.patch.homeAddress?.trim() || null }
          : {}),
        ...(input.patch.languagesSpoken !== undefined
          ? { languagesSpoken: input.patch.languagesSpoken?.trim() || null }
          : {}),
        ...(input.patch.bloodGroup !== undefined
          ? { bloodGroup: input.patch.bloodGroup?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.allergies !== undefined
          ? { allergies: input.patch.allergies?.trim() || null }
          : {}),
        ...(input.patch.specialNeeds !== undefined
          ? { specialNeeds: input.patch.specialNeeds?.trim() || null }
          : {}),
        ...(input.patch.medicalNotes !== undefined
          ? { medicalNotes: input.patch.medicalNotes?.trim() || null }
          : {}),
      });
      if (!row) {
        throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.updated',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { updatedFields: Object.keys(input.patch) },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public addGuardian(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    allowedCampusIds: string[] | null;
    guardian: ApplicantGuardianInput;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage guardians directly on the enrolled student profile.');
    }

    const normalizedPhone = assertValidMpesaPhone(input.guardian.phone).e164;
    const newGuardian: ApplicantGuardianRecord = {
      id: generateUuid(),
      fullName: input.guardian.fullName.trim(),
      phone: normalizedPhone,
      email: input.guardian.email?.trim().toLowerCase() || null,
      occupation: input.guardian.occupation?.trim() || null,
      nationalId: input.guardian.nationalId?.trim() || null,
      address: input.guardian.address?.trim() || null,
      relationship: input.guardian.relationship,
      isPrimary: Boolean(input.guardian.isPrimary),
      isEmergencyContact: input.guardian.isEmergencyContact ?? true,
    };

    // Multiple primary guardians are allowed.
    const nextGuardians = [...existing.guardians, newGuardian];

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        guardians: nextGuardians,
      })!;
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.guardian_added',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { guardianName: newGuardian.fullName, relationship: newGuardian.relationship },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public removeGuardian(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    guardianId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage guardians directly on the enrolled student profile.');
    }
    const target = existing.guardians.find((g) => g.id === input.guardianId);
    if (!target) {
      throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Guardian contact not found on this application.');
    }
    const nextGuardians = existing.guardians.filter((g) => g.id !== input.guardianId);

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        guardians: nextGuardians,
      })!;
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.guardian_removed',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { guardianName: target.fullName },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public addDocument(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    allowedCampusIds: string[] | null;
    document: ApplicantDocumentInput;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage documents directly on the enrolled student profile.');
    }
    return this.appendApplicantDocument(existing, input.document, input);
  }

  public removeDocument(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    documentId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage documents directly on the enrolled student profile.');
    }
    return this.deleteApplicantDocument(existing, input.documentId, input);
  }

  public addMyDocument(input: {
    applicantId: string;
    document: ApplicantDocumentInput;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.repo.findById(input.applicantId);
    if (!existing || existing.applicantUserId !== input.actorUserId) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Application not found.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications can no longer be modified.');
    }
    return this.appendApplicantDocument(existing, input.document, {
      organizationId: existing.organizationId,
      schoolId: existing.schoolId,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }

  public removeMyDocument(input: {
    applicantId: string;
    documentId: string;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.repo.findById(input.applicantId);
    if (!existing || existing.applicantUserId !== input.actorUserId) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Application not found.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications can no longer be modified.');
    }
    return this.deleteApplicantDocument(existing, input.documentId, {
      organizationId: existing.organizationId,
      schoolId: existing.schoolId,
      actorUserId: input.actorUserId,
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }

  private appendApplicantDocument(
    existing: ApplicantRecord,
    document: ApplicantDocumentInput,
    meta: {
      organizationId: string;
      schoolId: string;
      actorUserId: string;
      requestId: string;
      ip?: string | null;
      userAgent?: string | null;
    }
  ): ApplicantWithDetails {
    const current = existing.documents ?? [];
    if (current.length >= MAX_APPLICANT_DOCUMENTS) {
      throw new ApiError(
        400,
        'DOCUMENT_LIMIT_REACHED',
        `You can attach up to ${MAX_APPLICANT_DOCUMENTS} documents per application.`
      );
    }
    const newDoc: ApplicantDocumentRecord = {
      id: generateUuid(),
      type: document.type,
      name: document.name.trim(),
      mimeType: document.mimeType,
      sizeBytes: document.sizeBytes,
      dataUrl: document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, meta.schoolId, meta.organizationId, {
        documents: [...current, newDoc],
      })!;
      this.audit.record({
        organizationId: meta.organizationId,
        schoolId: meta.schoolId,
        campusId: existing.campusId,
        actorUserId: meta.actorUserId,
        action: 'applicant.document_added',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return row;
    });
    return this.enrich(updated, this.buildMaps(meta.organizationId, meta.schoolId));
  }

  private deleteApplicantDocument(
    existing: ApplicantRecord,
    documentId: string,
    meta: {
      organizationId: string;
      schoolId: string;
      actorUserId: string;
      requestId: string;
      ip?: string | null;
      userAgent?: string | null;
    }
  ): ApplicantWithDetails {
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found on this application.');
    }
    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, meta.schoolId, meta.organizationId, {
        documents: current.filter((d) => d.id !== documentId),
      })!;
      this.audit.record({
        organizationId: meta.organizationId,
        schoolId: meta.schoolId,
        campusId: existing.campusId,
        actorUserId: meta.actorUserId,
        action: 'applicant.document_removed',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { documentId: target.id, documentType: target.type, name: target.name },
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return row;
    });
    return this.enrich(updated, this.buildMaps(meta.organizationId, meta.schoolId));
  }

  public transitionApplicant(input: TransitionApplicantInput): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }

    if (input.action !== 'ADD_NOTE') {
      if (existing.status === 'ENROLLED') {
        throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications cannot change workflow status.');
      }
      const allowed = ALLOWED_FROM_STATUS[input.action];
      if (!allowed.includes(existing.status)) {
        throw new ApiError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot perform "${input.action}" when application status is "${existing.status}".`
        );
      }
    }

    if ((input.action === 'REJECT' || input.action === 'WITHDRAW') && !(input.comment && input.comment.trim().length >= 2)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Please provide a brief reason for this decision.');
    }

    const actor = this.lookupActor(input.actorUserId);
    const now = new Date().toISOString();
    const toStatus: ApplicantStatus =
      input.action === 'ADD_NOTE' || input.action === 'RECOMMEND'
        ? existing.status
        : ACTION_TO_STATUS[input.action];

    const patch: Partial<ApplicantRecord> = {
      status: toStatus,
    };
    if (input.action === 'SCHEDULE_INTERVIEW') {
      const location = input.interviewLocation?.trim() || '';
      if (!location) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Please enter the interview location or room.');
      }
      const rawIds =
        Array.isArray(input.interviewFacilitatorIds) && input.interviewFacilitatorIds.length > 0
          ? input.interviewFacilitatorIds
          : input.interviewFacilitatorId?.trim()
            ? [input.interviewFacilitatorId.trim()]
            : [];
      const matchedFacilitators = this.resolveEligibleFacilitators(
        input.organizationId,
        input.schoolId,
        input.allowedCampusIds,
        rawIds
      );
      patch.interviewDate = input.interviewDate?.trim() || null;
      patch.interviewLocation = location;
      patch.interviewFacilitators = matchedFacilitators;
      patch.interviewFacilitatorId = matchedFacilitators[0].id;
      patch.interviewFacilitatorName = matchedFacilitators[0].fullName;
      patch.interviewFacilitatorRole = matchedFacilitators[0].roleLabel;
    }
    if (input.action === 'RECOMMEND') {
      patch.recommendedByUserId = input.actorUserId;
      patch.recommendedByName = actor.fullName ?? actor.email ?? 'Reviewer';
      patch.recommendedAt = now;
    }
    if (input.action === 'APPROVE' || input.action === 'REJECT' || input.action === 'WITHDRAW') {
      patch.reviewedByUserId = input.actorUserId;
      patch.reviewedByName = actor.fullName ?? actor.email ?? 'Approver';
      patch.decisionReason = input.comment?.trim() || null;
      patch.decidedAt = now;
    }
    if (input.action === 'WAITLIST') {
      patch.decisionReason = input.comment?.trim() || null;
    }
    if (input.action === 'REOPEN') {
      patch.decisionReason = null;
      patch.decidedAt = null;
    }

    const workflowAction = ACTION_TO_WORKFLOW_EVENT[input.action];

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, patch)!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        applicantId: row.id,
        action: workflowAction,
        fromStatus: existing.status,
        toStatus,
        comment: input.comment?.trim() || null,
        metadata:
          input.action === 'SCHEDULE_INTERVIEW'
            ? {
                interviewDate: patch.interviewDate ?? null,
                interviewLocation: patch.interviewLocation ?? null,
                interviewFacilitatorId: patch.interviewFacilitatorId ?? null,
                interviewFacilitatorName: patch.interviewFacilitatorName ?? null,
                interviewFacilitatorRole: patch.interviewFacilitatorRole ?? null,
                interviewFacilitators: patch.interviewFacilitators ?? [],
                rescheduled: existing.status === 'INTERVIEW_SCHEDULED',
              }
            : undefined,
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: `applicant.${workflowAction.toLowerCase()}`,
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          fromStatus: existing.status,
          toStatus,
          ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public bulkScheduleInterviews(input: BulkScheduleInterviewInput): BulkScheduleInterviewResult {
    const location = input.interviewLocation.trim();
    if (!location) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Please enter the interview location or room.');
    }

    const uniqueApplicantIds = Array.from(new Set(input.applicantIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueApplicantIds.length === 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Select at least one applicant.');
    }

    const matchedFacilitators = this.resolveEligibleFacilitators(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.interviewFacilitatorIds
    );

    const normalizedBaseDate = input.interviewDate?.trim() || null;
    const normalizedStartTime = input.startTime?.trim() || null;
    const slotDuration =
      normalizedBaseDate && normalizedStartTime && input.slotDurationMinutes
        ? input.slotDurationMinutes
        : null;
    const comment = input.comment?.trim() || null;
    const actor = this.lookupActor(input.actorUserId);
    const now = new Date().toISOString();
    const allowedStatuses = ALLOWED_FROM_STATUS.SCHEDULE_INTERVIEW;

    const { updatedRows, skipped } = this.db.transaction(() => {
      const updatedRows: ApplicantRecord[] = [];
      const skipped: BulkScheduleInterviewSkipped[] = [];
      const roundRobinSlotCount = new Map<string, number>();

      for (const applicantId of uniqueApplicantIds) {
        const existing = this.getApplicantScoped(
          input.organizationId,
          input.schoolId,
          input.allowedCampusIds,
          applicantId
        );
        if (!existing) {
          skipped.push({
            applicantId,
            reason: 'Applicant record not found in your scope.',
          });
          continue;
        }
        if (existing.status === 'ENROLLED') {
          skipped.push({
            applicantId,
            applicationNumber: existing.applicationNumber,
            reason: 'Already enrolled as a student.',
          });
          continue;
        }
        if (!allowedStatuses.includes(existing.status)) {
          skipped.push({
            applicantId,
            applicationNumber: existing.applicationNumber,
            reason: `Status "${existing.status}" cannot be scheduled for interview.`,
          });
          continue;
        }

        const updatedIndex = updatedRows.length;
        const isRoundRobin = input.distribution === 'ROUND_ROBIN' && matchedFacilitators.length > 1;
        const assignedFacilitator = isRoundRobin
          ? matchedFacilitators[updatedIndex % matchedFacilitators.length]
          : null;
        const assignedSet: InterviewFacilitatorRef[] = assignedFacilitator
          ? [assignedFacilitator]
          : matchedFacilitators;

        let nextFacilitators: InterviewFacilitatorRef[];
        if (input.mode === 'APPEND') {
          const merged = new Map<string, InterviewFacilitatorRef>();
          for (const prev of normalizeApplicantFacilitators(existing)) {
            merged.set(prev.id, prev);
          }
          for (const next of assignedSet) {
            merged.set(next.id, next);
          }
          nextFacilitators = Array.from(merged.values()).slice(0, 12);
        } else {
          nextFacilitators = assignedSet;
        }

        let nextInterviewDate: string | null;
        if (normalizedBaseDate) {
          let slotIndex = updatedIndex;
          if (isRoundRobin && assignedFacilitator) {
            slotIndex = roundRobinSlotCount.get(assignedFacilitator.id) ?? 0;
            roundRobinSlotCount.set(assignedFacilitator.id, slotIndex + 1);
          }
          nextInterviewDate = computeInterviewSlot(
            normalizedBaseDate,
            normalizedStartTime,
            slotDuration,
            slotIndex
          );
        } else {
          nextInterviewDate = existing.interviewDate;
        }

        const patch: Partial<ApplicantRecord> = {
          status: 'INTERVIEW_SCHEDULED',
          interviewDate: nextInterviewDate,
          interviewLocation: location,
          interviewFacilitators: nextFacilitators,
          interviewFacilitatorId: nextFacilitators[0].id,
          interviewFacilitatorName: nextFacilitators[0].fullName,
          interviewFacilitatorRole: nextFacilitators[0].roleLabel,
        };

        const row = this.repo.update(existing.id, input.schoolId, input.organizationId, patch)!;
        updatedRows.push(row);

        this.repo.insertWorkflowEvent({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: existing.campusId,
          applicantId: row.id,
          action: 'SCHEDULED_INTERVIEW',
          fromStatus: existing.status,
          toStatus: 'INTERVIEW_SCHEDULED',
          comment,
          metadata: {
            bulk: true,
            mode: input.mode,
            distribution: input.distribution,
            slotDurationMinutes: slotDuration,
            interviewDate: patch.interviewDate ?? null,
            interviewLocation: patch.interviewLocation ?? null,
            interviewFacilitatorId: patch.interviewFacilitatorId ?? null,
            interviewFacilitatorName: patch.interviewFacilitatorName ?? null,
            interviewFacilitatorRole: patch.interviewFacilitatorRole ?? null,
            interviewFacilitators: patch.interviewFacilitators ?? [],
            rescheduled: existing.status === 'INTERVIEW_SCHEDULED',
          },
          actorUserId: input.actorUserId,
          actorName: actor.fullName,
          actorEmail: actor.email,
          createdAt: now,
        });

        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: existing.campusId,
          actorUserId: input.actorUserId,
          action: 'applicant.scheduled_interview',
          entityType: 'applicant',
          entityId: row.id,
          metadata: {
            bulk: true,
            mode: input.mode,
            distribution: input.distribution,
            applicationNumber: row.applicationNumber,
            fromStatus: existing.status,
            toStatus: 'INTERVIEW_SCHEDULED',
            interviewDate: patch.interviewDate ?? null,
            interviewLocation: location,
            facilitatorIds: nextFacilitators.map((f) => f.id),
            ...(comment ? { comment } : {}),
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      if (updatedRows.length > 0) {
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: null,
          actorUserId: input.actorUserId,
          action: 'applicant.bulk_interview_assigned',
          entityType: 'school',
          entityId: input.schoolId,
          metadata: {
            totalRequested: uniqueApplicantIds.length,
            updatedCount: updatedRows.length,
            skippedCount: skipped.length,
            mode: input.mode,
            distribution: input.distribution,
            interviewDate: normalizedBaseDate,
            startTime: normalizedStartTime,
            slotDurationMinutes: slotDuration,
            interviewLocation: location,
            facilitatorIds: matchedFacilitators.map((f) => f.id),
            facilitatorNames: matchedFacilitators.map((f) => f.fullName),
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      return { updatedRows, skipped };
    });

    const maps = this.buildMaps(input.organizationId, input.schoolId);
    return {
      totalRequested: uniqueApplicantIds.length,
      updatedCount: updatedRows.length,
      skippedCount: skipped.length,
      updated: updatedRows.map((row) => this.enrich(row, maps)),
      skipped,
    };
  }

  public reassignBranch(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    campusId: string;
    reason: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications cannot be reassigned.');
    }
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (school?.operatingModel === 'STANDALONE') {
      throw new ApiError(400, 'STANDALONE_SCHOOL', 'Standalone schools do not support branch reassignment.');
    }
    if (input.campusId === existing.campusId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a different target branch.');
    }

    const nextCampusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.campusId,
      input.allowedCampusIds,
      { allowUnrestrictedSchoolTarget: input.allowedCampusIds === null }
    );

    const maps = this.buildMaps(input.organizationId, input.schoolId);
    const fromName = maps.campusNameById.get(existing.campusId) ?? 'Previous branch';
    const toName = maps.campusNameById.get(nextCampusId) ?? 'New branch';
    const actor = this.lookupActor(input.actorUserId);
    const now = new Date().toISOString();

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        campusId: nextCampusId,
        alternateCampusId:
          existing.alternateCampusId === nextCampusId ? null : existing.alternateCampusId,
      })!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: nextCampusId,
        applicantId: row.id,
        action: 'REASSIGNED_BRANCH',
        fromStatus: existing.status,
        toStatus: existing.status,
        comment: input.reason.trim(),
        metadata: { fromCampusName: fromName, toCampusName: toName },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: nextCampusId,
        actorUserId: input.actorUserId,
        action: 'applicant.branch_reassigned',
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          fromCampusName: fromName,
          toCampusName: toName,
          reason: input.reason.trim(),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return this.enrich(updated, maps);
  }

  public enrollApplicant(input: EnrollApplicantInput): {
    applicant: ApplicantWithDetails;
    student: StudentRecord;
    roleTransitioned?: { userId: string; fromRole: string; toRole: string } | null;
  } {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.convertedStudentId || existing.status === 'ENROLLED') {
      throw new ApiError(409, 'ALREADY_ENROLLED', 'This applicant has already been enrolled as a student.');
    }
    if (existing.status !== 'APPROVED') {
      throw new ApiError(
        409,
        'NOT_APPROVED',
        'Only approved applications can be enrolled. Approve the slot first.'
      );
    }

    const campusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.campusId ?? existing.campusId,
      input.allowedCampusIds
    );
    const stream = input.stream.trim();
    if (!stream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required to enroll the student.');
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const actor = this.lookupActor(input.actorUserId);

    const result = this.db.transaction(() => {
      const carriedDocuments = (existing.documents ?? []).map((doc) => ({ ...doc }));
      const resolvedAdmissionNumber =
        input.admissionNumber?.trim().toUpperCase() ||
        this.db.generateNextAdmissionNumber(input.schoolId);
      const student = this.db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        userId: existing.applicantUserId ?? null,
        admissionNumber: resolvedAdmissionNumber,
        firstName: existing.firstName,
        middleName: existing.middleName,
        lastName: existing.lastName,
        dateOfBirth: existing.dateOfBirth,
        gender: existing.gender,
        gradeLevel: input.gradeLevel.trim(),
        stream,
        admissionDate: today,
        status: 'ACTIVE',
        nationalNemisUpi: existing.nationalNemisUpi,
        medicalNotes: existing.medicalNotes,
        enrollmentSource: existing.source,
        intakeYear: existing.intakeYear ?? null,
        intakeTerm: existing.intakeTerm ?? null,
        boardingPreference: existing.boardingPreference ?? null,
        mealPlanPreference: existing.mealPlanPreference ?? null,
        transportRequired: existing.transportRequired ?? null,
        coCurricularInterests: existing.coCurricularInterests ?? null,
        previousSchool: existing.previousSchool ?? null,
        previousGradeCompleted: existing.previousGradeCompleted ?? null,
        reasonForTransfer: existing.reasonForTransfer ?? null,
        birthCertificateNumber: existing.birthCertificateNumber ?? null,
        nationality: existing.nationality ?? null,
        religion: existing.religion ?? null,
        languagesSpoken: existing.languagesSpoken ?? null,
        bloodGroup: existing.bloodGroup ?? null,
        county: existing.county ?? null,
        subCounty: existing.subCounty ?? null,
        homeAddress: existing.homeAddress ?? null,
        allergies: existing.allergies ?? null,
        specialNeeds: existing.specialNeeds ?? null,
        documents: carriedDocuments,
        sourceApplicationId: existing.id,
        sourceApplicationNumber: existing.applicationNumber,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      // Carry forward all applicant guardian contacts onto the enrolled student record.
      for (const g of existing.guardians) {
        const existingGuardian = this.db.tables.guardians.find(
          (row) =>
            row.organizationId === input.organizationId &&
            row.schoolId === input.schoolId &&
            row.phone === g.phone &&
            row.deletedAt === null
        );
        const guardianId = existingGuardian
          ? existingGuardian.id
          : this.db.insertGuardian({
              id: generateUuid(),
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              fullName: g.fullName,
              phone: g.phone,
              email: g.email,
              nationalIdNumber: g.nationalId ?? null,
              occupation: g.occupation,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            }).id;

        this.db.insertStudentGuardian({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: student.id,
          guardianId,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
          isEmergencyContact: g.isEmergencyContact,
          createdAt: now,
          deletedAt: null,
        });
      }

      const applicantRow = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        campusId,
        status: 'ENROLLED',
        convertedStudentId: student.id,
        convertedAdmissionNumber: student.admissionNumber,
        enrolledAt: now,
      })!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        applicantId: existing.id,
        action: 'ENROLLED',
        fromStatus: 'APPROVED',
        toStatus: 'ENROLLED',
        comment: `Enrolled as ${student.admissionNumber} (${student.gradeLevel} ${student.stream ?? ''}).`,
        metadata: {
          studentId: student.id,
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
        },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.enrolled',
        entityType: 'applicant',
        entityId: existing.id,
        metadata: {
          applicationNumber: existing.applicationNumber,
          studentId: student.id,
          admissionNumber: student.admissionNumber,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      let roleTransitioned: { userId: string; fromRole: string; toRole: string } | null = null;
      if (existing.applicantUserId) {
        const linkedUser = this.db.tables.users.find(
          (u) => u.id === existing.applicantUserId && u.deletedAt === null
        );
        if (linkedUser) {
          this.ensureSchoolMembershipRole({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            userId: linkedUser.id,
            assignRoleKey: 'student',
            replaceRoleKey: 'user',
            actorUserId: input.actorUserId,
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
          const previousRole = linkedUser.roleKey ?? 'user';
          if (!linkedUser.isPlatformAdmin && previousRole === 'user') {
            this.db.updateUser(linkedUser.id, { roleKey: 'student' });
          }
          roleTransitioned = {
            userId: linkedUser.id,
            fromRole: previousRole,
            toRole: 'student',
          };
          this.audit.record({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            actorUserId: input.actorUserId,
            action: 'user.role_transitioned',
            entityType: 'user',
            entityId: linkedUser.id,
            metadata: {
              fromRole: previousRole,
              toRole: 'student',
              reason: 'application.enrolled',
              applicationNumber: existing.applicationNumber,
              studentId: student.id,
              admissionNumber: student.admissionNumber,
            },
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        }
      }

      this.db.insertStatusAuditLog({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        entityType: 'STUDENT',
        entityId: student.id,
        fromStatus: null,
        toStatus: 'ACTIVE',
        reason: `Enrolled from application ${existing.applicationNumber}`,
        changedBy: input.actorUserId,
        metadata: {
          admissionNumber: student.admissionNumber,
          sourceApplicationId: existing.id,
        },
        changedAt: now,
      });

      const schoolYears = this.db.tables.academicYears.filter(
        (y) =>
          y.organizationId === input.organizationId &&
          y.schoolId === input.schoolId &&
          y.deletedAt === null
      );
      const matchingYear =
        (existing.intakeYear
          ? schoolYears.find(
              (y) =>
                y.status !== 'CLOSED' &&
                (y.code.includes(existing.intakeYear!) || y.name.includes(existing.intakeYear!))
            )
          : undefined) ??
        schoolYears.find((y) => y.isCurrent && y.status !== 'CLOSED') ??
        schoolYears.find((y) => y.status === 'ACTIVE');

      if (matchingYear) {
        const gradeMatch = this.db.tables.gradeLevels.find(
          (g) =>
            g.organizationId === input.organizationId &&
            g.schoolId === input.schoolId &&
            g.deletedAt === null &&
            g.name.trim().toLowerCase() === student.gradeLevel.trim().toLowerCase()
        );
        const classMatch = gradeMatch
          ? this.db.tables.classes.find(
              (c) =>
                c.organizationId === input.organizationId &&
                c.schoolId === input.schoolId &&
                c.campusId === campusId &&
                c.gradeLevelId === gradeMatch.id &&
                c.deletedAt === null &&
                (!student.stream ||
                  (c.streamName ?? '').trim().toLowerCase() === student.stream.trim().toLowerCase())
            ) ??
            this.db.tables.classes.find(
              (c) =>
                c.organizationId === input.organizationId &&
                c.schoolId === input.schoolId &&
                c.campusId === campusId &&
                c.gradeLevelId === gradeMatch.id &&
                c.deletedAt === null
            )
          : undefined;

        const boardingType = existing.boardingPreference === 'BOARDING' ? 'BOARDING' : 'DAY';
        const placement = this.db.insertPlacement({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId,
          studentId: student.id,
          academicYearId: matchingYear.id,
          gradeLevelId: gradeMatch?.id ?? null,
          classId: classMatch?.id ?? null,
          boardingType,
          status: 'ASSIGNED',
          effectiveFrom: now,
          endedAt: null,
          notes: `Initial placement from application ${existing.applicationNumber}`,
          createdBy: input.actorUserId,
          createdAt: now,
          updatedAt: now,
        });

        this.db.insertStatusAuditLog({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId,
          entityType: 'PLACEMENT',
          entityId: placement.id,
          fromStatus: null,
          toStatus: 'ASSIGNED',
          reason: `Initial placement from application ${existing.applicationNumber}`,
          changedBy: input.actorUserId,
          metadata: { studentId: student.id, academicYearId: matchingYear.id },
          changedAt: now,
        });

        if (classMatch) {
          this.db.insertStudentEnrollment({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            studentId: student.id,
            academicYearId: matchingYear.id,
            classId: classMatch.id,
            status: 'ENROLLED',
            enrolledAt: now,
            endedAt: null,
            notes: `Enrolled from application ${existing.applicationNumber}`,
            createdAt: now,
            updatedAt: now,
          });
        }

        const yearTerms = this.db.tables.terms.filter(
          (t) =>
            t.organizationId === input.organizationId &&
            t.schoolId === input.schoolId &&
            t.academicYearId === matchingYear.id &&
            t.deletedAt === null &&
            t.status !== 'CLOSED'
        );
        const intakeTermSeq =
          existing.intakeTerm === 'TERM_1'
            ? 1
            : existing.intakeTerm === 'TERM_2'
              ? 2
              : existing.intakeTerm === 'TERM_3'
                ? 3
                : null;
        const matchingTerm =
          (intakeTermSeq !== null
            ? yearTerms.find((t) => t.sequenceOrder === intakeTermSeq)
            : undefined) ??
          yearTerms.find((t) => t.isCurrent) ??
          yearTerms.sort((a, b) => a.sequenceOrder - b.sequenceOrder)[0];

        if (matchingTerm) {
          const termEnrollment = this.db.insertTermEnrollment({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            studentId: student.id,
            placementId: placement.id,
            termId: matchingTerm.id,
            status: 'PENDING_FEES',
            enrolledAt: null,
            droppedAt: null,
            notes: `Initial term enrollment from application ${existing.applicationNumber}`,
            createdAt: now,
            updatedAt: now,
          });

          this.db.insertStatusAuditLog({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId,
            entityType: 'TERM_ENROLLMENT',
            entityId: termEnrollment.id,
            fromStatus: null,
            toStatus: 'PENDING_FEES',
            reason: `Initial term enrollment from application ${existing.applicationNumber}`,
            changedBy: input.actorUserId,
            metadata: { studentId: student.id, termId: matchingTerm.id },
            changedAt: now,
          });
        }
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'student.enrolled',
        entityType: 'student',
        entityId: student.id,
        metadata: {
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
          sourceApplicationNumber: existing.applicationNumber,
          documentsTransferred: carriedDocuments.length,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { applicantRow, student, roleTransitioned };
    });

    this.events.emit({
      name: 'StudentEnrolled',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: {
        studentId: result.student.id,
        admissionNumber: result.student.admissionNumber,
        sourceApplicationId: existing.id,
        userId: existing.applicantUserId ?? null,
      },
    });

    return {
      applicant: this.enrich(result.applicantRow, this.buildMaps(input.organizationId, input.schoolId)),
      student: result.student,
      roleTransitioned: result.roleTransitioned,
    };
  }

  public getApplicantActivity(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ) {
    const existing = this.getApplicantScoped(organizationId, schoolId, allowedCampusIds, applicantId);
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }

    const userMap = new Map(this.db.tables.users.map((u) => [u.id, u]));
    return this.db
      .withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
        this.db
          .selectAuditLogs()
          .filter(
            (l) =>
              l.schoolId === schoolId &&
              l.entityType === 'applicant' &&
              l.entityId === applicantId
          )
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100)
      .map((l) => {
        const actor = l.actorUserId ? userMap.get(l.actorUserId) : undefined;
        return {
          id: l.id,
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          actorName: actor?.fullName ?? null,
          actorEmail: actor?.email ?? null,
          metadata: l.metadata,
          requestId: l.requestId,
          createdAt: l.createdAt,
        };
      });
  }
}
