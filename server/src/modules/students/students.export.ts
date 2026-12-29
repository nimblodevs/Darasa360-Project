import { parseExportDate, type ExportColumnDef } from '../../common/utils/export.helpers.ts';
import type {
  Gender,
  GuardianLinkRecord,
  GuardianRelationship,
  StudentStatus,
  StudentWithGuardians,
} from './students.types.ts';

export interface StudentExportRow extends StudentWithGuardians {
  organizationName?: string;
  schoolName?: string;
  schoolCode?: string;
}

const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  PENDING: 'Pending',
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
  GRADUATED: 'Graduated',
  TRANSFERRED: 'Transferred',
  WITHDRAWN: 'Withdrawn',
};

const GENDER_LABELS: Record<Gender, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  OTHER: 'Other',
};

const RELATIONSHIP_LABELS: Record<GuardianRelationship, string> = {
  MOTHER: 'Mother',
  FATHER: 'Father',
  GUARDIAN: 'Guardian',
  SPONSOR: 'Sponsor',
  OTHER: 'Other',
};

export function formatStudentStatusLabel(status: StudentStatus): string {
  return STUDENT_STATUS_LABELS[status] ?? status;
}

function formatGenderLabel(gender: Gender): string {
  return GENDER_LABELS[gender] ?? gender;
}

function formatRelationshipLabel(rel: GuardianRelationship): string {
  return RELATIONSHIP_LABELS[rel] ?? rel;
}

function computeAgeYears(dateOfBirth: string | null | undefined): number | string {
  if (!dateOfBirth) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth.trim());
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : '';
}

function getFullName(s: StudentWithGuardians): string {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

function pickPrimaryGuardian(guardians: GuardianLinkRecord[]): GuardianLinkRecord | null {
  return guardians.find((g) => g.isPrimary) ?? guardians[0] ?? null;
}

function pickEmergencyGuardian(guardians: GuardianLinkRecord[]): GuardianLinkRecord | null {
  return guardians.find((g) => g.isEmergencyContact) ?? pickPrimaryGuardian(guardians);
}

function formatVerificationSummary(guardian: GuardianLinkRecord | null): string {
  if (!guardian) return '';
  const phoneVerified = Boolean(guardian.phoneVerifiedAt);
  const emailVerified = Boolean(guardian.email && guardian.emailVerifiedAt);
  if (phoneVerified && emailVerified) return 'Phone & Email';
  if (phoneVerified) return 'Phone only';
  if (emailVerified) return 'Email only';
  return 'Unverified';
}

function formatOtherGuardians(
  guardians: GuardianLinkRecord[],
  primary: GuardianLinkRecord | null
): string {
  const others = primary ? guardians.filter((g) => g.linkId !== primary.linkId) : [];
  if (others.length === 0) return '';
  return others
    .map((g) => {
      const rel = formatRelationshipLabel(g.relationship);
      const phone = g.phone ? ` · ${g.phone}` : '';
      return `${g.fullName} (${rel})${phone}`;
    })
    .join('; ');
}

export function buildStudentExportColumns(options?: {
  includeOrganization?: boolean;
  includeSchool?: boolean;
}): ExportColumnDef<StudentExportRow>[] {
  const cols: ExportColumnDef<StudentExportRow>[] = [];

  if (options?.includeOrganization) {
    cols.push({
      header: 'Organization',
      key: 'organizationName',
      width: 24,
      value: (s) => s.organizationName ?? '',
    });
  }
  if (options?.includeSchool) {
    cols.push(
      {
        header: 'School',
        key: 'schoolName',
        width: 26,
        value: (s) => s.schoolName ?? '',
      },
      {
        header: 'School Code',
        key: 'schoolCode',
        width: 14,
        asText: true,
        value: (s) => s.schoolCode ?? '',
      }
    );
  }

  cols.push(
    {
      header: 'Admission Number',
      key: 'admissionNumber',
      width: 18,
      asText: true,
      value: (s) => s.admissionNumber,
    },
    {
      header: 'First Name',
      key: 'firstName',
      width: 16,
      value: (s) => s.firstName,
    },
    {
      header: 'Middle Name',
      key: 'middleName',
      width: 16,
      value: (s) => s.middleName ?? '',
    },
    {
      header: 'Last Name',
      key: 'lastName',
      width: 16,
      value: (s) => s.lastName,
    },
    {
      header: 'Full Name',
      key: 'fullName',
      width: 26,
      value: (s) => getFullName(s),
    },
    {
      header: 'Gender',
      key: 'gender',
      width: 11,
      value: (s) => formatGenderLabel(s.gender),
    },
    {
      header: 'Date of Birth',
      key: 'dateOfBirth',
      width: 14,
      value: (s) => parseExportDate(s.dateOfBirth),
    },
    {
      header: 'Age',
      key: 'age',
      width: 8,
      value: (s) => computeAgeYears(s.dateOfBirth),
    },
    {
      header: 'Grade Level',
      key: 'gradeLevel',
      width: 14,
      value: (s) => s.gradeLevel,
    },
    {
      header: 'Stream',
      key: 'stream',
      width: 14,
      value: (s) => s.stream ?? '',
    },
    {
      header: 'Campus',
      key: 'campusName',
      width: 20,
      value: (s) => s.campusName ?? '',
    },
    {
      header: 'Admission Date',
      key: 'admissionDate',
      width: 14,
      value: (s) => parseExportDate(s.admissionDate),
    },
    {
      header: 'NEMIS UPI',
      key: 'nationalNemisUpi',
      width: 16,
      asText: true,
      value: (s) => s.nationalNemisUpi ?? '',
    },
    {
      header: 'Status',
      key: 'status',
      width: 14,
      value: (s) => formatStudentStatusLabel(s.status),
    },
    {
      header: 'Record State',
      key: 'recordState',
      width: 13,
      value: (s) => (s.deletedAt ? 'Archived' : 'Active'),
    },
    {
      header: 'Medical Notes',
      key: 'medicalNotes',
      width: 28,
      value: (s) => s.medicalNotes ?? '',
    },
    {
      header: 'Guardians Count',
      key: 'guardiansCount',
      width: 14,
      value: (s) => s.guardians.length,
    },
    {
      header: 'Primary Guardian',
      key: 'primaryGuardianName',
      width: 24,
      value: (s) => pickPrimaryGuardian(s.guardians)?.fullName ?? '',
    },
    {
      header: 'Relationship',
      key: 'primaryGuardianRelationship',
      width: 14,
      value: (s) => {
        const g = pickPrimaryGuardian(s.guardians);
        return g ? formatRelationshipLabel(g.relationship) : '';
      },
    },
    {
      header: 'Primary Guardian Phone',
      key: 'primaryGuardianPhone',
      width: 20,
      asText: true,
      value: (s) => pickPrimaryGuardian(s.guardians)?.phone ?? '',
    },
    {
      header: 'Primary Guardian Email',
      key: 'primaryGuardianEmail',
      width: 26,
      value: (s) => pickPrimaryGuardian(s.guardians)?.email ?? '',
    },
    {
      header: 'Primary Guardian Occupation',
      key: 'primaryGuardianOccupation',
      width: 20,
      value: (s) => pickPrimaryGuardian(s.guardians)?.occupation ?? '',
    },
    {
      header: 'Primary Contact Verified',
      key: 'primaryContactVerified',
      width: 18,
      value: (s) => formatVerificationSummary(pickPrimaryGuardian(s.guardians)),
    },
    {
      header: 'Emergency Contact',
      key: 'emergencyContactName',
      width: 24,
      value: (s) => pickEmergencyGuardian(s.guardians)?.fullName ?? '',
    },
    {
      header: 'Emergency Phone',
      key: 'emergencyContactPhone',
      width: 20,
      asText: true,
      value: (s) => pickEmergencyGuardian(s.guardians)?.phone ?? '',
    },
    {
      header: 'Other Guardians',
      key: 'otherGuardians',
      width: 34,
      value: (s) => formatOtherGuardians(s.guardians, pickPrimaryGuardian(s.guardians)),
    },
    {
      header: 'Created',
      key: 'createdAt',
      width: 14,
      value: (s) => parseExportDate(s.createdAt),
    },
    {
      header: 'Last Updated',
      key: 'updatedAt',
      width: 14,
      value: (s) => parseExportDate(s.updatedAt),
    }
  );

  return cols;
}
