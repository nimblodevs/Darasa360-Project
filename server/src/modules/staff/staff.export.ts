import { parseExportDate, type ExportColumnDef } from '../../common/utils/export.helpers.ts';
import type {
  EmploymentType,
  StaffStatus,
  StaffWithAssignments,
} from './staff.types.ts';

export interface StaffExportRow extends StaffWithAssignments {
  organizationName?: string;
  schoolName?: string;
  schoolCode?: string;
}

const STAFF_STATUS_LABELS: Record<StaffStatus, string> = {
  ACTIVE: 'Active',
  ON_LEAVE: 'On Leave',
  SUSPENDED: 'Suspended',
  INACTIVE: 'Inactive',
};

const EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  PART_TIME: 'Part-Time',
  INTERN: 'Intern',
};

export function formatStaffStatusLabel(status: StaffStatus): string {
  return STAFF_STATUS_LABELS[status] ?? status;
}

export function formatEmploymentTypeLabel(type: EmploymentType): string {
  return EMPLOYMENT_TYPE_LABELS[type] ?? type;
}

function formatClassTeacherAssignments(staff: StaffWithAssignments): string {
  return staff.assignments
    .filter((a) => a.roleType === 'CLASS_TEACHER')
    .map((a) => {
      const cls = a.className ?? 'Class';
      return a.academicYearName ? `${cls} (${a.academicYearName})` : cls;
    })
    .join('; ');
}

function formatSubjectAssignments(staff: StaffWithAssignments): string {
  return staff.assignments
    .filter((a) => a.roleType === 'SUBJECT_TEACHER')
    .map((a) => {
      const subject = a.subjectName ?? 'Subject';
      const cls = a.className ?? 'Class';
      return a.academicYearName ? `${subject} - ${cls} (${a.academicYearName})` : `${subject} - ${cls}`;
    })
    .join('; ');
}

export function buildStaffExportColumns(options?: {
  includeOrganization?: boolean;
  includeSchool?: boolean;
}): ExportColumnDef<StaffExportRow>[] {
  const cols: ExportColumnDef<StaffExportRow>[] = [];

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
      header: 'Staff Number',
      key: 'staffNumber',
      width: 16,
      asText: true,
      value: (s) => s.staffNumber,
    },
    {
      header: 'Full Name',
      key: 'fullName',
      width: 24,
      value: (s) => s.fullName,
    },
    {
      header: 'Designation',
      key: 'designation',
      width: 22,
      value: (s) => s.designation,
    },
    {
      header: 'Department',
      key: 'department',
      width: 18,
      value: (s) => s.department ?? '',
    },
    {
      header: 'Campus',
      key: 'campusName',
      width: 20,
      value: (s) => s.campusName ?? '',
    },
    {
      header: 'Employment Type',
      key: 'employmentType',
      width: 16,
      value: (s) => formatEmploymentTypeLabel(s.employmentType),
    },
    {
      header: 'Email',
      key: 'email',
      width: 28,
      value: (s) => s.email,
    },
    {
      header: 'Email Verified',
      key: 'emailVerified',
      width: 14,
      value: (s) => (s.emailVerifiedAt ? 'Yes' : 'No'),
    },
    {
      header: 'Phone Number',
      key: 'phone',
      width: 18,
      asText: true,
      value: (s) => s.phone ?? '',
    },
    {
      header: 'Phone Verified',
      key: 'phoneVerified',
      width: 14,
      value: (s) => (!s.phone ? '' : s.phoneVerifiedAt ? 'Yes' : 'No'),
    },
    {
      header: 'Status',
      key: 'status',
      width: 14,
      value: (s) => formatStaffStatusLabel(s.status),
    },
    {
      header: 'Record State',
      key: 'recordState',
      width: 13,
      value: (s) => (s.deletedAt ? 'Archived' : 'Active'),
    },
    {
      header: 'Assignments Count',
      key: 'assignmentsCount',
      width: 14,
      value: (s) => s.assignments.length,
    },
    {
      header: 'Class Teacher Assignments',
      key: 'classTeacherAssignments',
      width: 30,
      value: (s) => formatClassTeacherAssignments(s),
    },
    {
      header: 'Subject Assignments',
      key: 'subjectAssignments',
      width: 36,
      value: (s) => formatSubjectAssignments(s),
    },
    {
      header: 'Linked Account',
      key: 'linkedAccount',
      width: 14,
      value: (s) => (s.userId ? 'Yes' : 'No'),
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
