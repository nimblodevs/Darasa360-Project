import type { DarasaDatabase } from '../../core/db.ts';
import type { ApplicantRecord, ApplicantWorkflowEvent } from './admissions.types.ts';

/**
 * Persistence boundary for applicant records and approval workflow events.
 */
export class AdmissionsRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public findAllBySchool(organizationId: string, schoolId: string): ApplicantRecord[] {
    return this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectApplicants().filter((a) => a.schoolId === schoolId)
    );
  }

  public findById(id: string): ApplicantRecord | null {
    return (
      this.db.tables.applicants.find((a) => a.id === id && a.deletedAt === null) ?? null
    );
  }

  public findByApplicantUserId(userId: string): ApplicantRecord[] {
    return this.db.tables.applicants
      .filter((a) => a.deletedAt === null && a.applicantUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public insert(row: ApplicantRecord): ApplicantRecord {
    return this.db.insertApplicant(row);
  }

  public update(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<ApplicantRecord>
  ): ApplicantRecord | null {
    return this.db.updateApplicant(id, schoolId, organizationId, patch);
  }

  public listWorkflowEvents(
    organizationId: string,
    schoolId: string,
    applicantId: string
  ): ApplicantWorkflowEvent[] {
    return this.db
      .withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
        this.db
          .selectApplicantWorkflowEvents()
          .filter((e) => e.schoolId === schoolId && e.applicantId === applicantId)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public insertWorkflowEvent(row: ApplicantWorkflowEvent): ApplicantWorkflowEvent {
    return this.db.insertApplicantWorkflowEvent(row);
  }

  public nextApplicationNumber(schoolId: string, year: number): string {
    const prefix = `APP-${year}-`;
    let maxSeq = 0;
    for (const row of this.db.tables.applicants) {
      if (row.schoolId !== schoolId) continue;
      if (!row.applicationNumber.startsWith(prefix)) continue;
      const suffix = row.applicationNumber.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        const num = Number.parseInt(suffix, 10);
        if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }
}
