import type { AuthzContext } from '../../common/types/authz-context.ts';
import { resolveEffectiveStaffSubject } from '../../common/utils/role-preview.ts';
import { ApiError } from '../../core/errors.ts';
import {
  buildAnnualP9VsP10AuditReport,
  buildSafeZipBuffer,
  type AnnualP9VsP10AuditReport,
} from './engines/export.engine.ts';
import type { P9AMonthRow, PayslipPdfEngine } from './engines/payslip-pdf.engine.ts';
import type { PayrollRepository } from './payroll.repository.ts';
import {
  assertPayrollCampusAccess,
  assertPayrollRead,
  isSchoolWidePayroll,
} from './payroll.service.ts';
import type { PayrollEntryRecord } from './payroll.types.ts';

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

export class KraP9Service {
  constructor(
    private readonly repo: PayrollRepository,
    private readonly pdf: PayslipPdfEngine
  ) {}

  private buildStaffMonths(
    schoolId: string,
    taxYear: number,
    staffId: string
  ): {
    staffName: string;
    employeeMainName: string;
    employeeOtherNames: string;
    staffKraPin: string;
    staffNumber: string;
    months: P9AMonthRow[];
  } | null {
    const paidRuns = this.repo
      .listRuns(schoolId)
      .filter((r) => r.status === 'PAID' && r.periodYear === taxYear);
    const runMap = new Map(paidRuns.map((r) => [r.id, r]));

    const entries = this.repo.store.entries.filter(
      (e) =>
        e.schoolId === schoolId &&
        e.staffId === staffId &&
        runMap.has(e.runId) &&
        e.disbursementStatus !== 'BOUNCED' &&
        e.payslipStatus !== 'REVOKED'
    );

    if (entries.length === 0) return null;

    const latest = entries[entries.length - 1];
    const byMonth = new Map<number, PayrollEntryRecord[]>();
    for (const e of entries) {
      const r = runMap.get(e.runId)!;
      const list = byMonth.get(r.periodMonth) ?? [];
      list.push(e);
      byMonth.set(r.periodMonth, list);
    }

    const months: P9AMonthRow[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const list = byMonth.get(month) ?? [];
      const sum = (fn: (e: PayrollEntryRecord) => number) => list.reduce((a, e) => a + fn(e), 0);

      const basicSalaryCents = sum((e) => e.grossPayCents);
      const benefitsNonCashCents = sum(
        (e) => e.nonCashBenefitsCents + (e.excessEmployerPensionBenefitCents ?? 0)
      );
      const valueOfQuartersCents = 0;
      const totalGrossPayCents = basicSalaryCents + benefitsNonCashCents + valueOfQuartersCents;
      const definedContrib30PctCents = Math.round(basicSalaryCents * 0.3);
      const definedContribActualCents = sum(
        (e) =>
          e.nssfTotalEmployeeCents +
          e.voluntaryPensionCents +
          e.lineItems
            .filter((i) => i.type === 'DEDUCTION' && i.isPreTax)
            .reduce((acc, i) => acc + i.amountCents, 0)
      );
      const isPostDec2024 = taxYear > 2024 || (taxYear === 2024 && month >= 12);
      const definedContribFixedCents =
        list.length > 0 ? (isPostDec2024 ? 3_000_000 : 2_000_000) : 0; // KES 30,000/mo from Dec 2024
      const affordableHousingLevyCents = sum((e) => e.housingLevyEmployeeCents);
      const shifCents = sum((e) => e.shifEmployeeCents);
      const prmfCents = sum((e) => e.allowableMedicalFundCents);
      const ownerOccupiedInterestCents = sum((e) => e.allowableMortgageInterestCents);
      const allowablePensionCents = sum((e) => e.allowablePensionCents);
      const totalDeductionsCents =
        allowablePensionCents +
        affordableHousingLevyCents +
        shifCents +
        prmfCents +
        ownerOccupiedInterestCents;

      months.push({
        month,
        basicSalaryCents,
        benefitsNonCashCents,
        valueOfQuartersCents,
        totalGrossPayCents,
        definedContrib30PctCents,
        definedContribActualCents,
        definedContribFixedCents,
        affordableHousingLevyCents,
        shifCents,
        prmfCents,
        ownerOccupiedInterestCents,
        totalDeductionsCents,
        chargeablePayCents: sum((e) => e.taxableIncomeCents),
        taxChargedCents: sum((e) => e.grossPayeCents),
        personalReliefCents: sum((e) => e.personalReliefCents),
        insuranceReliefCents: sum((e) => e.insuranceReliefCents),
        housingReliefCents: 0,
        payeTaxCents: sum((e) => e.netPayeCents),
      });
    }

    return {
      staffName: latest.fullName,
      employeeMainName: latest.fullName.toUpperCase(),
      employeeOtherNames: '',
      staffKraPin: (latest.kraPin || '').toUpperCase(),
      staffNumber: latest.staffNumber,
      months,
    };
  }

  public getAnnualSummary(ctx: AuthzContext, taxYear: number) {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const paidRuns = this.repo
      .listRuns(schoolId)
      .filter((r) => r.status === 'PAID' && r.periodYear === taxYear);
    const runMap = new Map(paidRuns.map((r) => [r.id, r]));

    const staffMap = new Map<
      string,
      {
        staffId: string;
        staffNumber: string;
        fullName: string;
        kraPin: string;
        monthsPaid: Set<number>;
        totalGrossCents: number;
        totalChargeableCents: number;
        totalPayeCents: number;
        totalNssfCents: number;
        totalShifCents: number;
        totalAhlCents: number;
      }
    >();

    for (const e of this.repo.store.entries) {
      if (e.schoolId !== schoolId || !runMap.has(e.runId)) continue;
      if (!isSchoolWidePayroll(ctx) && !ctx.authorizedCampusIds?.includes(e.campusId)) continue;
      if (e.disbursementStatus === 'BOUNCED' || e.payslipStatus === 'REVOKED') continue;
      const run = runMap.get(e.runId)!;
      let agg = staffMap.get(e.staffId);
      if (!agg) {
        agg = {
          staffId: e.staffId,
          staffNumber: e.staffNumber,
          fullName: e.fullName,
          kraPin: e.kraPin,
          monthsPaid: new Set(),
          totalGrossCents: 0,
          totalChargeableCents: 0,
          totalPayeCents: 0,
          totalNssfCents: 0,
          totalShifCents: 0,
          totalAhlCents: 0,
        };
        staffMap.set(e.staffId, agg);
      }
      agg.monthsPaid.add(run.periodMonth);
      agg.totalGrossCents +=
        e.grossPayCents + e.nonCashBenefitsCents + (e.excessEmployerPensionBenefitCents ?? 0);
      agg.totalChargeableCents += e.taxableIncomeCents;
      agg.totalPayeCents += e.netPayeCents;
      agg.totalNssfCents += e.nssfTotalEmployeeCents;
      agg.totalShifCents += e.shifEmployeeCents;
      agg.totalAhlCents += e.housingLevyEmployeeCents;
    }

    return Array.from(staffMap.values())
      .map((s) => ({
        staffId: s.staffId,
        staffNumber: s.staffNumber,
        fullName: s.fullName,
        kraPin: s.kraPin,
        monthsPaidCount: s.monthsPaid.size,
        totalGrossCents: s.totalGrossCents,
        totalChargeableCents: s.totalChargeableCents,
        totalPayeCents: s.totalPayeCents,
        totalNssfCents: s.totalNssfCents,
        totalShifCents: s.totalShifCents,
        totalAhlCents: s.totalAhlCents,
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  public async renderStaffP9aPdf(
    ctx: AuthzContext,
    taxYear: number,
    staffId: string,
    options?: { selfOnly?: boolean; subjectUserId?: string }
  ): Promise<{ filename: string; buffer: Buffer }> {
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    if (options?.selfOnly) {
      const targetUserId = options.subjectUserId ?? ctx.userId;
      const ownsStaff = this.repo.getDb().tables.staffProfiles.some(
        (s) => s.schoolId === schoolId && s.id === staffId && s.userId === targetUserId
      );
      if (!ownsStaff) {
        throw new ApiError(403, 'SELF_ACCESS_ONLY', 'You can only download your own Form P9A.');
      }
    } else {
      assertPayrollRead(ctx);
      const staff = this.repo.getDb().tables.staffProfiles.find(
        (s) => s.schoolId === schoolId && s.id === staffId && s.deletedAt === null
      );
      if (staff) {
        assertPayrollCampusAccess(ctx, staff.campusId);
      } else if (!isSchoolWidePayroll(ctx)) {
        throw new ApiError(403, 'CAMPUS_SCOPE_DENIED', 'You do not have access to this staff member.');
      }
    }

    const data = this.buildStaffMonths(schoolId, taxYear, staffId);
    if (!data) {
      throw new ApiError(404, 'P9A_NOT_FOUND', `No paid payroll entries found for ${taxYear}.`);
    }
    const settings = this.repo.getSettings(schoolId, organizationId);
    const school = this.repo.getDb().tables.schools.find((s) => s.id === schoolId);
    const buffer = await this.pdf.renderKraP9aPdf({
      schoolName: school?.name ?? 'Darasa360° School',
      employerKraPin: settings.employerKraPin,
      taxYear,
      ...data,
    });
    const safePin = (data.staffKraPin || data.staffNumber).replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      filename: `KRA_P9A_${taxYear}_${safePin}.pdf`,
      buffer,
    };
  }

  public async renderMyP9aPdf(
    ctx: AuthzContext,
    taxYear: number,
    viewAsStaffId?: string | null
  ): Promise<{ filename: string; buffer: Buffer }> {
    const { schoolId } = requireSchoolContext(ctx);
    const subject = resolveEffectiveStaffSubject(this.repo.getDb(), ctx, viewAsStaffId);
    const staff = this.repo.getDb().tables.staffProfiles.find(
      (s) => s.schoolId === schoolId && s.userId === subject.userId && s.deletedAt === null
    );
    if (!staff) {
      throw new ApiError(404, 'STAFF_PROFILE_NOT_LINKED', 'Your account is not linked to a staff profile.');
    }
    return this.renderStaffP9aPdf(ctx, taxYear, staff.id, {
      selfOnly: true,
      subjectUserId: subject.userId,
    });
  }

  public listMyP9Years(ctx: AuthzContext, viewAsStaffId?: string | null): number[] {
    const { schoolId } = requireSchoolContext(ctx);
    const subject = resolveEffectiveStaffSubject(this.repo.getDb(), ctx, viewAsStaffId);
    const paidYears = new Set<number>();
    const paidRuns = new Map(
      this.repo.listRuns(schoolId).filter((r) => r.status === 'PAID').map((r) => [r.id, r])
    );
    for (const e of this.repo.store.entries) {
      if (e.schoolId === schoolId && e.userId === subject.userId && paidRuns.has(e.runId)) {
        if (e.disbursementStatus !== 'BOUNCED' && e.payslipStatus !== 'REVOKED') {
          paidYears.add(paidRuns.get(e.runId)!.periodYear);
        }
      }
    }
    return Array.from(paidYears).sort((a, b) => b - a);
  }

  public async buildBulkP9aZip(
    ctx: AuthzContext,
    taxYear: number
  ): Promise<{ filename: string; buffer: Buffer }> {
    assertPayrollRead(ctx);
    const summary = this.getAnnualSummary(ctx, taxYear);
    if (summary.length === 0) {
      throw new ApiError(404, 'NO_P9A_DATA', `No paid payroll runs exist for tax year ${taxYear}.`);
    }
    const files: Array<{ filename: string; data: Buffer }> = [];
    for (const item of summary) {
      const rendered = await this.renderStaffP9aPdf(ctx, taxYear, item.staffId);
      files.push({ filename: rendered.filename, data: rendered.buffer });
    }
    return {
      filename: `KRA_P9A_BULK_${taxYear}.zip`,
      buffer: buildSafeZipBuffer(files),
    };
  }

  public crossCheckP10(
    ctx: AuthzContext,
    taxYear: number,
    uploadedP10Rows: ReadonlyArray<{
      month: number;
      itaxAckNumber?: string | null;
      filedGrossPayCents: number;
      filedChargeablePayCents: number;
      filedPayePaidCents: number;
    }>
  ): AnnualP9VsP10AuditReport {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const paidRuns = this.repo
      .listRuns(schoolId)
      .filter((r) => r.status === 'PAID' && r.periodYear === taxYear);
    const runMap = new Map(paidRuns.map((r) => [r.id, r]));

    const monthlyTotals = new Map<
      number,
      { month: number; grossPayCents: number; chargeablePayCents: number; payeDeductedCents: number }
    >();
    for (const e of this.repo.store.entries) {
      if (e.schoolId !== schoolId || !runMap.has(e.runId)) continue;
      if (!isSchoolWidePayroll(ctx) && !ctx.authorizedCampusIds?.includes(e.campusId)) continue;
      if (e.disbursementStatus === 'BOUNCED' || e.payslipStatus === 'REVOKED') continue;
      const m = runMap.get(e.runId)!.periodMonth;
      const agg = monthlyTotals.get(m) ?? {
        month: m,
        grossPayCents: 0,
        chargeablePayCents: 0,
        payeDeductedCents: 0,
      };
      agg.grossPayCents +=
        e.grossPayCents + e.nonCashBenefitsCents + (e.excessEmployerPensionBenefitCents ?? 0);
      agg.chargeablePayCents += e.taxableIncomeCents;
      agg.payeDeductedCents += e.netPayeCents;
      monthlyTotals.set(m, agg);
    }

    return buildAnnualP9VsP10AuditReport(
      taxYear,
      Array.from(monthlyTotals.values()),
      uploadedP10Rows
    );
  }
}
