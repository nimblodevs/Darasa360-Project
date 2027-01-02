import type { AuthzContext } from '../../common/types/authz-context.ts';
import { resolveEffectiveStaffSubject } from '../../common/utils/role-preview.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import { applyLoanRepayment, computeScheduledLoanInstallments } from './engines/deduction-ledger.engine.ts';
import {
  findKenyaBank,
  formatCombinedBankBranchCode,
  getKenyaBanks,
  maskTail,
} from './engines/export.engine.ts';
import { calculateProration, prorateAmountCents } from './engines/proration.engine.ts';
import { calculateKenyaPayroll } from './engines/statutory-kenya.engine.ts';
import type { PayrollRepository } from './payroll.repository.ts';
import type { PayrollStorageService } from './payroll-storage.ts';
import {
  EDITABLE_PAYROLL_STATUSES,
  PAYROLL_STATE_TRANSITIONS,
  type CustomPayrollLineItem,
  type HrPayrollIntegrationHooks,
  type KenyaBankInfo,
  type KenyaStatutoryRateConfig,
  type NssfTier2Destination,
  type PayrollEntryRecord,
  type PayrollRunRecord,
  type PayrollRunReviewRecord,
  type PayrollRunStatus,
  type ProfileTier2Destination,
  type SchoolPayrollSettingsRecord,
  type StaffBankChangeRequestRecord,
  type StaffBankChangeRequestView,
  type StaffLoanRecord,
  type StaffPayrollProfileRecord,
  type StaffPayrollProfileView,
} from './payroll.types.ts';

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required for Payroll operations.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

function hasAnyPerm(ctx: AuthzContext, keys: string[]): boolean {
  if (ctx.isPlatformAdmin) return true;
  return keys.some((k) => ctx.permissions.includes(k));
}

export function assertPayrollRead(ctx: AuthzContext): void {
  if (!hasAnyPerm(ctx, ['payroll.read', 'payroll.prepare', 'payroll.approve'])) {
    throw new ApiError(403, 'PAYROLL_FORBIDDEN', 'You do not have permission to view payroll records.');
  }
}

export function assertPayrollPrepare(ctx: AuthzContext): void {
  if (!hasAnyPerm(ctx, ['payroll.prepare', 'payroll.approve'])) {
    throw new ApiError(403, 'PAYROLL_ROLE_FORBIDDEN', 'Only HR Officers, Bursars, Campus Admins, or School Admins can prepare payroll.');
  }
}

export function assertPayrollApprove(ctx: AuthzContext): void {
  if (!hasAnyPerm(ctx, ['payroll.approve'])) {
    throw new ApiError(403, 'PAYROLL_APPROVE_FORBIDDEN', 'Only a School Admin or Organization Admin can authorize this payroll action.');
  }
}

export function isSchoolWidePayroll(ctx: AuthzContext): boolean {
  if (ctx.isPlatformAdmin) return true;
  return ctx.roleKeys.some((r) =>
    ['organization_admin', 'school_admin', 'bursar', 'hr_officer', 'auditor'].includes(r)
  );
}

export function assertPayrollCampusAccess(ctx: AuthzContext, campusId: string | null): void {
  if (isSchoolWidePayroll(ctx) || !campusId) return;
  if (!ctx.authorizedCampusIds?.includes(campusId)) {
    throw new ApiError(403, 'CAMPUS_SCOPE_DENIED', 'You do not have access to this campus payroll data.');
  }
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'STAFF', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

function validateKenyaBankAccount(bankCode: string, accountNumber: string): void {
  const bank = findKenyaBank(bankCode);
  if (!bank) {
    throw new ApiError(400, 'INVALID_BANK_CODE', `Unsupported CBK bank code "${bankCode}".`);
  }
  const digits = accountNumber.replace(/\D+/g, '');
  if (!bank.accountLengths.includes(digits.length)) {
    throw new ApiError(
      400,
      'INVALID_ACCOUNT_LENGTH',
      `${bank.shortName} account numbers must be ${bank.accountLengths.join(' or ')} digits long.`
    );
  }
}

function sanitizeEntryForResponse(entry: PayrollEntryRecord) {
  const {
    bankAccountEncrypted: _b,
    mpesaPhoneEncrypted: _m,
    ...rest
  } = entry;
  return rest;
}

export function sumPreTaxCustomDeductions(entry: PayrollEntryRecord): number {
  const ratioProration = {
    totalPeriodDays: entry.totalPeriodDays,
    employedDays: entry.employedDays,
    unpaidLeaveDays: entry.unpaidLeaveDays,
    payableDays: Math.max(0, entry.employedDays - entry.unpaidLeaveDays),
    isProrated: Math.max(0, entry.employedDays - entry.unpaidLeaveDays) < entry.totalPeriodDays,
  };
  return (entry.lineItems ?? [])
    .filter((i) => i.type === 'DEDUCTION' && i.isPreTax)
    .reduce((acc, i) => acc + (i.isProratable ? prorateAmountCents(i.amountCents, ratioProration) : i.amountCents), 0);
}

export class PayrollService {
  constructor(
    private readonly repo: PayrollRepository,
    private readonly storage: PayrollStorageService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown,
    private readonly hrHooks?: HrPayrollIntegrationHooks
  ) {}

  public listKenyaBanks(): KenyaBankInfo[] {
    return getKenyaBanks();
  }

  // ---- Settings & Statutory Rate Configs ----
  public getSettings(ctx: AuthzContext): SchoolPayrollSettingsRecord {
    assertPayrollRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    return this.repo.getSettings(schoolId, organizationId);
  }

  public updateSettings(
    ctx: AuthzContext,
    patch: Partial<SchoolPayrollSettingsRecord>
  ): SchoolPayrollSettingsRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const current = this.repo.getSettings(schoolId, organizationId);
    const updated: SchoolPayrollSettingsRecord = {
      ...current,
      ...patch,
      schoolId,
      organizationId,
      updatedAt: new Date().toISOString(),
    };
    this.repo.upsertSettings(updated);
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.settings.updated',
      entityType: 'school_payroll_settings',
      entityId: schoolId,
      metadata: {
        nssfTier2ContractedOut: updated.nssfTier2ContractedOut,
        prorationBasis: updated.prorationBasis,
        enforcePayrollMakerChecker: updated.enforcePayrollMakerChecker,
      },
      requestId: ctx.requestId,
    });
    return updated;
  }

  public listStatutoryConfigs(ctx: AuthzContext): KenyaStatutoryRateConfig[] {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    return this.repo.listStatutoryConfigs(schoolId);
  }

  private assertValidPayeBands(bands: KenyaStatutoryRateConfig['paye']['bands']): void {
    if (bands.length === 0) {
      throw new ApiError(400, 'INVALID_PAYE_BANDS', 'At least one PAYE tax band is required.');
    }
    for (let i = 0; i < bands.length - 1; i += 1) {
      if (bands[i].bandWidthCents === null || bands[i].bandWidthCents! <= 0) {
        throw new ApiError(
          400,
          'INVALID_PAYE_BANDS',
          'Only the final PAYE tax band can be unbounded. Provide a positive width for earlier bands.'
        );
      }
    }
    if (bands[bands.length - 1].bandWidthCents !== null) {
      throw new ApiError(
        400,
        'INVALID_PAYE_BANDS',
        'The final PAYE tax band must have no upper limit to cover all higher earnings.'
      );
    }
  }

  public createStatutoryConfig(
    ctx: AuthzContext,
    input: Omit<KenyaStatutoryRateConfig, 'id' | 'schoolId' | 'createdAt'>
  ): KenyaStatutoryRateConfig {
    assertPayrollApprove(ctx);
    this.assertValidPayeBands(input.paye.bands);
    if (input.nssf.tier2LimitCents < input.nssf.tier1LimitCents) {
      throw new ApiError(
        400,
        'INVALID_NSSF_LIMITS',
        'NSSF Tier II upper limit cannot be lower than Tier I limit.'
      );
    }
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const created = this.repo.insertStatutoryConfig({
      ...input,
      id: generateUuid(),
      schoolId,
      createdAt: new Date().toISOString(),
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.statutory_config.created',
      entityType: 'statutory_rate_config',
      entityId: created.id,
      metadata: { label: created.label, effectiveFrom: created.effectiveFrom },
      requestId: ctx.requestId,
    });
    return created;
  }

  public updateStatutoryConfig(
    ctx: AuthzContext,
    configId: string,
    input: Omit<KenyaStatutoryRateConfig, 'id' | 'schoolId' | 'createdAt'>
  ): KenyaStatutoryRateConfig {
    assertPayrollApprove(ctx);
    this.assertValidPayeBands(input.paye.bands);
    if (input.nssf.tier2LimitCents < input.nssf.tier1LimitCents) {
      throw new ApiError(
        400,
        'INVALID_NSSF_LIMITS',
        'NSSF Tier II upper limit cannot be lower than Tier I limit.'
      );
    }
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const existing = this.repo.findStatutoryConfigById(schoolId, configId);
    if (!existing) {
      throw new ApiError(404, 'STATUTORY_CONFIG_NOT_FOUND', 'Statutory rate schedule not found.');
    }
    if (existing.schoolId === null) {
      throw new ApiError(
        400,
        'BUILTIN_RATE_PROTECTED',
        'Built-in baseline rates cannot be edited directly. Duplicate this schedule with a new effective date instead.'
      );
    }
    const updated = this.repo.updateStatutoryConfig({
      ...input,
      id: existing.id,
      schoolId,
      createdAt: existing.createdAt,
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.statutory_config.updated',
      entityType: 'statutory_rate_config',
      entityId: updated.id,
      metadata: { label: updated.label, effectiveFrom: updated.effectiveFrom },
      requestId: ctx.requestId,
    });
    return updated;
  }

  public deleteStatutoryConfig(ctx: AuthzContext, configId: string): { deleted: boolean } {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const existing = this.repo.findStatutoryConfigById(schoolId, configId);
    if (!existing) {
      throw new ApiError(404, 'STATUTORY_CONFIG_NOT_FOUND', 'Statutory rate schedule not found.');
    }
    if (existing.schoolId === null) {
      throw new ApiError(
        400,
        'BUILTIN_RATE_PROTECTED',
        'Built-in baseline rates cannot be deleted.'
      );
    }
    const usedByFinalizedRun = this.repo
      .listRuns(schoolId)
      .some(
        (r) =>
          r.rateConfigId === configId &&
          (r.status === 'SUBMITTED' || r.status === 'APPROVED' || r.status === 'PAID')
      );
    if (usedByFinalizedRun) {
      throw new ApiError(
        409,
        'STATUTORY_CONFIG_IN_USE',
        'This schedule is referenced by a submitted, approved, or paid payroll run and cannot be deleted.'
      );
    }
    const deleted = this.repo.deleteStatutoryConfig(schoolId, configId);
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.statutory_config.deleted',
      entityType: 'statutory_rate_config',
      entityId: configId,
      metadata: { label: existing.label, effectiveFrom: existing.effectiveFrom },
      requestId: ctx.requestId,
    });
    return { deleted };
  }

  public recalculateRunRates(
    ctx: AuthzContext,
    runId: string
  ): { run: PayrollRunRecord; rateConfig: KenyaStatutoryRateConfig; updatedEntries: number } {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertEditable(run);

    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(
      schoolId,
      run.periodYear,
      run.periodMonth
    );
    const entries = this.repo.listEntriesByRun(schoolId, runId);

    const saved = this.repo.transaction(() => {
      for (const entry of entries) {
        const nextEntry = this.computeEntryAmounts(entry, rateConfig, settings);
        if (nextEntry.netPayCents < 0) {
          throw new ApiError(
            400,
            'NEGATIVE_NET_PAY',
            `Applying "${rateConfig.label}" would cause negative net pay for ${entry.fullName}. Adjust deductions before recalculating.`
          );
        }
        this.repo.updateEntry(schoolId, entry.id, nextEntry);
      }
      this.repo.updateRun(schoolId, runId, { rateConfigId: rateConfig.id });
      return this.repo.rollupRunTotals(schoolId, runId)!;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.rates_recalculated',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: {
        runNumber: run.runNumber,
        rateConfigId: rateConfig.id,
        rateConfigLabel: rateConfig.label,
        updatedEntries: entries.length,
      },
      requestId: ctx.requestId,
    });

    return { run: saved, rateConfig, updatedEntries: entries.length };
  }

  // ---- Staff Payroll Profiles (references existing staff_profiles without duplicating identity) ----
  private buildProfileView(
    schoolId: string,
    staff: {
      id: string;
      campusId: string;
      userId?: string | null;
      staffNumber: string;
      fullName: string;
      email?: string | null;
      department?: string | null;
      designation?: string | null;
      hireDate?: string | null;
      contractEndDate?: string | null;
      nationalIdNumber?: string | null;
      kraPin?: string | null;
      staffEmployerType?: 'BOM' | 'TSC_SECONDED';
      campusAllocations?: Array<{ campusId: string; campusName?: string; percentage: number }>;
    },
    profile: StaffPayrollProfileRecord | null
  ): StaffPayrollProfileView {
    const bank = findKenyaBank(profile?.bankCode);
    const campusMap = new Map(
      this.repo
        .getDb()
        .tables.campuses.filter((c) => c.schoolId === schoolId && c.deletedAt === null)
        .map((c) => [c.id, c.name])
    );
    const rawAllocations =
      profile?.campusAllocations && profile.campusAllocations.length > 0
        ? profile.campusAllocations
        : staff.campusAllocations && staff.campusAllocations.length > 0
          ? staff.campusAllocations
          : [{ campusId: staff.campusId, percentage: 100 }];
    const campusAllocations = rawAllocations.map((a) => ({
      campusId: a.campusId,
      campusName: campusMap.get(a.campusId) ?? 'Campus',
      percentage: a.percentage,
    }));
    return {
      id: profile?.id ?? `unconfigured:${staff.id}`,
      organizationId: profile?.organizationId ?? '',
      schoolId,
      campusId: staff.campusId,
      staffId: staff.id,
      userId: staff.userId ?? profile?.userId ?? null,
      staffNumber: staff.staffNumber,
      fullName: staff.fullName,
      email: staff.email ?? null,
      department: staff.department ?? null,
      designation: staff.designation ?? null,
      hireDate: staff.hireDate ?? null,
      contractEndDate: staff.contractEndDate ?? null,
      nationalIdNumberMasked: maskTail(staff.nationalIdNumber, 3),
      kraPin: profile?.kraPinOverride || staff.kraPin || null,
      basicSalaryCents: profile?.basicSalaryCents ?? 0,
      housingAllowanceCents: profile?.housingAllowanceCents ?? 0,
      transportAllowanceCents: profile?.transportAllowanceCents ?? 0,
      otherAllowancesCents: profile?.otherAllowancesCents ?? 0,
      isResident: profile?.isResident ?? true,
      isPrimaryEmployee: profile?.isPrimaryEmployee ?? true,
      staffEmployerType: profile?.staffEmployerType ?? staff.staffEmployerType ?? 'BOM',
      secondaryFlatPayeRateBps: profile?.secondaryFlatPayeRateBps ?? null,
      campusAllocations,
      hasDisabilityExemption: profile?.hasDisabilityExemption ?? false,
      disabilityCertificateRef: profile?.disabilityCertificateRef ?? null,
      nssfNumberMasked: profile?.nssfNumberMasked ?? null,
      shaNumberMasked: profile?.shaNumberMasked ?? null,
      helbAccountMasked: profile?.helbAccountMasked ?? null,
      paymentChannel: profile?.paymentChannel ?? 'BANK',
      bankCode: profile?.bankCode ?? null,
      bankName: bank?.shortName ?? null,
      bankBranchCode: profile?.bankBranchCode ?? null,
      bankBranchCombined: formatCombinedBankBranchCode(
        profile?.bankCode,
        profile?.bankBranchCode,
        profile?.paymentChannel ?? 'BANK'
      ),
      bankAccountMasked: profile?.bankAccountMasked ?? null,
      mpesaPhoneMasked: profile?.mpesaPhoneMasked ?? null,
      voluntaryPensionCents: profile?.voluntaryPensionCents ?? 0,
      employerRbaMatchCents: profile?.employerRbaMatchCents ?? 0,
      nssfTier2Destination: profile?.nssfTier2Destination ?? 'SCHOOL_DEFAULT',
      postRetirementMedicalFundCents: profile?.postRetirementMedicalFundCents ?? 0,
      mortgageInterestCents: profile?.mortgageInterestCents ?? 0,
      qualifyingInsurancePremiumCents: profile?.qualifyingInsurancePremiumCents ?? 0,
      monthlyHelbCents: profile?.monthlyHelbCents ?? 0,
      monthlySaccoCents: profile?.monthlySaccoCents ?? 0,
      isActive: profile?.isActive ?? false,
      updatedAt: profile?.updatedAt ?? '',
    };
  }

  public listProfiles(ctx: AuthzContext): StaffPayrollProfileView[] {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const staffRows = this.repo.getDb().tables.staffProfiles.filter(
      (s) => s.schoolId === schoolId && s.deletedAt === null && s.status !== 'INACTIVE'
    );
    const profiles = new Map(
      this.repo.listProfiles(schoolId).map((p) => [p.staffId, p])
    );
    return staffRows
      .filter((s) => isSchoolWidePayroll(ctx) || ctx.authorizedCampusIds?.includes(s.campusId))
      .map((s) => this.buildProfileView(schoolId, s, profiles.get(s.id) ?? null))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  public getProfile(ctx: AuthzContext, staffId: string): StaffPayrollProfileView {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const staff = this.repo.getDb().tables.staffProfiles.find(
      (s) => s.schoolId === schoolId && s.id === staffId && s.deletedAt === null
    );
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in this school.');
    assertPayrollCampusAccess(ctx, staff.campusId);
    const profile = this.repo.findProfileByStaffId(schoolId, staffId);
    return this.buildProfileView(schoolId, staff, profile);
  }

  public upsertProfile(
    ctx: AuthzContext,
    staffId: string,
    input: {
      basicSalaryCents: number;
      housingAllowanceCents: number;
      transportAllowanceCents: number;
      otherAllowancesCents: number;
      isResident: boolean;
      isPrimaryEmployee: boolean;
      staffEmployerType?: 'BOM' | 'TSC_SECONDED';
      secondaryFlatPayeRateBps?: number | null;
      campusAllocations?: Array<{ campusId: string; percentage: number }>;
      hasDisabilityExemption: boolean;
      disabilityCertificateRef?: string | null;
      nssfNumber?: string | null;
      shaNumber?: string | null;
      helbAccountNumber?: string | null;
      kraPinOverride?: string | null;
      paymentChannel: 'BANK' | 'MPESA';
      bankCode?: string | null;
      bankBranchCode?: string | null;
      bankAccountNumber?: string | null;
      mpesaPhone?: string | null;
      voluntaryPensionCents: number;
      employerRbaMatchCents: number;
      nssfTier2Destination?: ProfileTier2Destination;
      postRetirementMedicalFundCents: number;
      mortgageInterestCents: number;
      qualifyingInsurancePremiumCents: number;
      monthlyHelbCents: number;
      monthlySaccoCents: number;
      isActive: boolean;
    }
  ): StaffPayrollProfileView {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const staff = this.repo.getDb().tables.staffProfiles.find(
      (s) => s.schoolId === schoolId && s.id === staffId && s.deletedAt === null
    );
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in this school.');
    assertPayrollCampusAccess(ctx, staff.campusId);

    const existing = this.repo.findProfileByStaffId(schoolId, staffId);

    if (input.paymentChannel === 'BANK' && input.bankAccountNumber && input.bankCode) {
      validateKenyaBankAccount(input.bankCode, input.bankAccountNumber);
    }

    const now = new Date().toISOString();
    const nssfEnc = input.nssfNumber !== undefined && input.nssfNumber
      ? this.repo.encrypt(input.nssfNumber)
      : existing?.nssfNumberEncrypted ?? null;
    const shaEnc = input.shaNumber !== undefined && input.shaNumber
      ? this.repo.encrypt(input.shaNumber)
      : existing?.shaNumberEncrypted ?? null;
    const helbEnc = input.helbAccountNumber !== undefined && input.helbAccountNumber
      ? this.repo.encrypt(input.helbAccountNumber)
      : existing?.helbAccountEncrypted ?? null;
    const bankEnc = input.bankAccountNumber !== undefined && input.bankAccountNumber
      ? this.repo.encrypt(input.bankAccountNumber.replace(/\s+/g, ''))
      : existing?.bankAccountEncrypted ?? null;
    const mpesaEnc = input.mpesaPhone !== undefined && input.mpesaPhone
      ? this.repo.encrypt(input.mpesaPhone.replace(/\s+/g, ''))
      : existing?.mpesaPhoneEncrypted ?? null;

    let validatedAllocations = input.campusAllocations ?? existing?.campusAllocations ?? staff.campusAllocations;
    if (input.campusAllocations && input.campusAllocations.length > 0) {
      const validCampusIds = new Set(
        this.repo
          .getDb()
          .tables.campuses.filter((c) => c.schoolId === schoolId && c.deletedAt === null)
          .map((c) => c.id)
      );
      for (const a of input.campusAllocations) {
        if (!validCampusIds.has(a.campusId)) {
          throw new ApiError(400, 'INVALID_CAMPUS_ALLOCATION', 'Allocation campus does not belong to this school.');
        }
      }
      validatedAllocations = input.campusAllocations.map((a) => ({
        campusId: a.campusId,
        percentage: Math.round(a.percentage * 100) / 100,
      }));
    }

    const resolvedEmployerType =
      input.staffEmployerType ?? existing?.staffEmployerType ?? staff.staffEmployerType ?? 'BOM';
    const resolvedSecondaryRateBps =
      input.secondaryFlatPayeRateBps !== undefined
        ? input.secondaryFlatPayeRateBps
        : existing?.secondaryFlatPayeRateBps ?? (resolvedEmployerType === 'TSC_SECONDED' && !input.isPrimaryEmployee ? 3000 : null);

    const record: StaffPayrollProfileRecord = {
      id: existing?.id ?? generateUuid(),
      organizationId,
      schoolId,
      campusId: staff.campusId,
      staffId: staff.id,
      userId: staff.userId ?? existing?.userId ?? null,
      basicSalaryCents: input.basicSalaryCents,
      housingAllowanceCents: input.housingAllowanceCents,
      transportAllowanceCents: input.transportAllowanceCents,
      otherAllowancesCents: input.otherAllowancesCents,
      isResident: input.isResident,
      isPrimaryEmployee: input.isPrimaryEmployee,
      staffEmployerType: resolvedEmployerType,
      secondaryFlatPayeRateBps: input.isPrimaryEmployee ? null : resolvedSecondaryRateBps,
      campusAllocations: validatedAllocations,
      hasDisabilityExemption: input.hasDisabilityExemption,
      disabilityCertificateRef: input.disabilityCertificateRef ?? null,
      nssfNumberEncrypted: nssfEnc,
      nssfNumberMasked: input.nssfNumber ? maskTail(input.nssfNumber, 4) : existing?.nssfNumberMasked ?? null,
      shaNumberEncrypted: shaEnc,
      shaNumberMasked: input.shaNumber ? maskTail(input.shaNumber, 4) : existing?.shaNumberMasked ?? null,
      helbAccountEncrypted: helbEnc,
      helbAccountMasked: input.helbAccountNumber ? maskTail(input.helbAccountNumber, 4) : existing?.helbAccountMasked ?? null,
      kraPinOverride: input.kraPinOverride ? input.kraPinOverride.toUpperCase() : existing?.kraPinOverride ?? null,
      paymentChannel: input.paymentChannel,
      bankCode: input.bankCode ?? existing?.bankCode ?? null,
      bankBranchCode: input.bankBranchCode ?? existing?.bankBranchCode ?? null,
      bankAccountEncrypted: bankEnc,
      bankAccountMasked: input.bankAccountNumber ? maskTail(input.bankAccountNumber, 4) : existing?.bankAccountMasked ?? null,
      mpesaPhoneEncrypted: mpesaEnc,
      mpesaPhoneMasked: input.mpesaPhone ? maskTail(input.mpesaPhone, 4) : existing?.mpesaPhoneMasked ?? null,
      voluntaryPensionCents: input.voluntaryPensionCents,
      employerRbaMatchCents: input.employerRbaMatchCents,
      nssfTier2Destination: input.nssfTier2Destination ?? existing?.nssfTier2Destination ?? 'SCHOOL_DEFAULT',
      postRetirementMedicalFundCents: input.postRetirementMedicalFundCents,
      mortgageInterestCents: input.mortgageInterestCents,
      qualifyingInsurancePremiumCents: input.qualifyingInsurancePremiumCents,
      monthlyHelbCents: input.monthlyHelbCents,
      monthlySaccoCents: input.monthlySaccoCents,
      isActive: input.isActive,
      updatedBy: ctx.userId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.repo.upsertProfile(record);
    this.audit.record({
      organizationId,
      schoolId,
      campusId: staff.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.profile.upserted',
      entityType: 'staff_payroll_profile',
      entityId: record.id,
      metadata: {
        staffId: staff.id,
        previousBasicSalaryCents: existing?.basicSalaryCents ?? null,
        nextBasicSalaryCents: record.basicSalaryCents,
        paymentChannel: record.paymentChannel,
        bankAccountMasked: record.bankAccountMasked,
      },
      requestId: ctx.requestId,
    });
    return this.buildProfileView(schoolId, staff, record);
  }

  // ---- Staff Loans & Advances ----
  public listLoans(ctx: AuthzContext, staffId?: string): StaffLoanRecord[] {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    return this.repo
      .listLoans(schoolId, staffId)
      .filter((l) => isSchoolWidePayroll(ctx) || ctx.authorizedCampusIds?.includes(l.campusId));
  }

  public createLoan(
    ctx: AuthzContext,
    input: {
      staffId: string;
      loanType: StaffLoanRecord['loanType'];
      description: string;
      principalCents: number;
      monthlyInstallmentCents: number;
      disbursedDate?: string;
    }
  ): StaffLoanRecord {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const staff = this.repo.getDb().tables.staffProfiles.find(
      (s) => s.schoolId === schoolId && s.id === input.staffId && s.deletedAt === null
    );
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found.');
    assertPayrollCampusAccess(ctx, staff.campusId);

    const now = new Date().toISOString();
    const loan = this.repo.insertLoan({
      id: generateUuid(),
      organizationId,
      schoolId,
      campusId: staff.campusId,
      staffId: staff.id,
      staffName: staff.fullName,
      loanType: input.loanType,
      description: input.description,
      principalCents: input.principalCents,
      remainingBalanceCents: input.principalCents,
      monthlyInstallmentCents: Math.min(input.monthlyInstallmentCents, input.principalCents),
      disbursedDate: input.disbursedDate ?? now.slice(0, 10),
      status: 'ACTIVE',
      createdBy: ctx.userId,
      createdAt: now,
      updatedAt: now,
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: staff.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.loan.created',
      entityType: 'staff_loan',
      entityId: loan.id,
      metadata: { staffId: staff.id, loanType: loan.loanType, principalCents: loan.principalCents },
      requestId: ctx.requestId,
    });
    return loan;
  }

  public updateLoanStatus(
    ctx: AuthzContext,
    loanId: string,
    patch: { status: StaffLoanRecord['status']; monthlyInstallmentCents?: number }
  ): StaffLoanRecord {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const existing = this.repo.findLoanById(schoolId, loanId);
    if (!existing) throw new ApiError(404, 'LOAN_NOT_FOUND', 'Staff loan not found.');
    assertPayrollCampusAccess(ctx, existing.campusId);
    const updated = this.repo.updateLoan(schoolId, loanId, patch)!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: existing.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.loan.updated',
      entityType: 'staff_loan',
      entityId: updated.id,
      metadata: { status: updated.status, monthlyInstallmentCents: updated.monthlyInstallmentCents },
      requestId: ctx.requestId,
    });
    return updated;
  }

  // ---- Internal Calculation Helper ----
  public computeEntryAmounts(
    entry: PayrollEntryRecord,
    rateConfig: KenyaStatutoryRateConfig,
    settings: SchoolPayrollSettingsRecord
  ): PayrollEntryRecord {
    const proration = calculateProration({
      periodYear: Number(entry.createdAt.slice(0, 4)) || new Date().getUTCFullYear(),
      periodMonth: Number(entry.createdAt.slice(5, 7)) || new Date().getUTCMonth() + 1,
      unpaidLeaveDays: entry.unpaidLeaveDays,
      basis: settings.prorationBasis,
    });
    const ratioProration = {
      totalPeriodDays: entry.totalPeriodDays,
      employedDays: entry.employedDays,
      unpaidLeaveDays: entry.unpaidLeaveDays,
      payableDays: Math.max(0, entry.employedDays - entry.unpaidLeaveDays),
      isProrated: Math.max(0, entry.employedDays - entry.unpaidLeaveDays) < entry.totalPeriodDays,
    };
    const pBasic = prorateAmountCents(entry.baseBasicSalaryCents, ratioProration);
    const pHouse = prorateAmountCents(entry.baseHousingAllowanceCents, ratioProration);
    const pTransport = prorateAmountCents(entry.baseTransportAllowanceCents, ratioProration);
    const pOther = prorateAmountCents(entry.baseOtherAllowancesCents, ratioProration);

    let customTaxableAllowances = 0;
    let customPensionableAllowances = 0;
    let customPreTaxDeductions = 0;
    let customPostTaxDeductions = 0;

    for (const item of entry.lineItems) {
      const scaled = item.isProratable ? prorateAmountCents(item.amountCents, ratioProration) : item.amountCents;
      if (item.type === 'ALLOWANCE') {
        if (item.isTaxable) customTaxableAllowances += scaled;
        if (item.isPensionable) customPensionableAllowances += scaled;
      } else {
        if (item.isPreTax) customPreTaxDeductions += scaled;
        else customPostTaxDeductions += scaled;
      }
    }

    const grossPayCents = Math.max(
      0,
      pBasic +
        pHouse +
        pTransport +
        pOther +
        entry.overtimeCents +
        entry.bonusCents +
        entry.leavePayCents +
        customTaxableAllowances -
        entry.unpaidLeaveDeductionCents
    );

    const pensionablePayCents = Math.max(
      0,
      pBasic + pHouse + customPensionableAllowances - entry.unpaidLeaveDeductionCents
    );

    const calc = calculateKenyaPayroll(
      {
        grossPayCents,
        pensionablePayCents,
        nonCashBenefitsCents: entry.nonCashBenefitsCents,
        // Tier II is ALWAYS mandatory under NSSF Act 2013; contracting out routes Tier II to RBA instead of waiving it.
        nssfTier1Only: false,
        isResident: entry.isResident,
        isPrimaryEmployee: entry.isPrimaryEmployee,
        staffEmployerType: entry.staffEmployerType,
        secondaryFlatPayeRateBps: entry.secondaryFlatPayeRateBps,
        hasDisabilityExemption: entry.hasDisabilityExemption,
        voluntaryPensionCents: entry.voluntaryPensionCents + customPreTaxDeductions,
        employerRbaMatchCents: entry.employerRbaMatchCents,
        postRetirementMedicalFundCents: entry.postRetirementMedicalFundCents,
        mortgageInterestCents: entry.mortgageInterestCents,
        qualifyingInsurancePremiumCents: entry.insuranceReliefCents > 0
          ? Math.round((entry.insuranceReliefCents * 10_000) / rateConfig.paye.insuranceReliefRateBps)
          : 0,
        helbDeductionCents: entry.helbDeductionCents,
        saccoDeductionCents: entry.saccoDeductionCents,
        advanceRecoveryCents: entry.advanceRecoveryCents,
        otherPostTaxDeductionsCents: customPostTaxDeductions,
      },
      rateConfig
    );

    // Keep track of unused proration variable avoided cleanly
    void proration;

    return {
      ...entry,
      payableDays: ratioProration.payableDays,
      isProrated: ratioProration.isProrated,
      proratedBasicSalaryCents: pBasic,
      proratedHousingAllowanceCents: pHouse,
      proratedTransportAllowanceCents: pTransport,
      proratedOtherAllowancesCents: pOther,
      grossPayCents: calc.grossPayCents,
      pensionablePayCents: calc.pensionablePayCents,
      nssfTier1EmployeeCents: calc.nssfTier1EmployeeCents,
      nssfTier2EmployeeCents: calc.nssfTier2EmployeeCents,
      nssfTotalEmployeeCents: calc.nssfTotalEmployeeCents,
      nssfTier1EmployerCents: calc.nssfTier1EmployerCents,
      nssfTier2EmployerCents: calc.nssfTier2EmployerCents,
      nssfTotalEmployerCents: calc.nssfTotalEmployerCents,
      nssfTier2Destination:
        entry.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF'),
      shifEmployeeCents: calc.shifEmployeeCents,
      housingLevyEmployeeCents: calc.housingLevyEmployeeCents,
      housingLevyEmployerCents: calc.housingLevyEmployerCents,
      allowablePensionCents: calc.allowablePensionCents,
      excessEmployerPensionBenefitCents: calc.excessEmployerPensionBenefitCents,
      allowableMedicalFundCents: calc.allowableMedicalFundCents,
      allowableMortgageInterestCents: calc.allowableMortgageInterestCents,
      disabilityExemptionAppliedCents: calc.disabilityExemptionAppliedCents,
      allowableDeductionsCents: calc.allowableDeductionsCents,
      taxableIncomeCents: calc.taxableIncomeCents,
      grossPayeCents: calc.grossPayeCents,
      personalReliefCents: calc.personalReliefCents,
      insuranceReliefCents: calc.insuranceReliefCents,
      netPayeCents: calc.netPayeCents,
      otherPostTaxDeductionsCents: calc.otherPostTaxDeductionsCents,
      totalStatutoryDeductionsCents: calc.totalStatutoryDeductionsCents,
      totalDeductionsCents: calc.totalDeductionsCents,
      netPayCents: calc.netPayCents,
      nitaEmployerLevyCents: calc.nitaEmployerLevyCents,
      totalEmployerContributionsCents: calc.totalEmployerContributionsCents,
      totalCostToCompanyCents: calc.totalCostToCompanyCents,
      updatedAt: new Date().toISOString(),
    };
  }

  // ---- State Machine Guards ----
  private assertValidTransition(current: PayrollRunStatus, target: PayrollRunStatus): void {
    const allowed = PAYROLL_STATE_TRANSITIONS[current] ?? [];
    if (!allowed.includes(target)) {
      throw new ApiError(
        409,
        'INVALID_PAYROLL_STATE_TRANSITION',
        `Cannot transition payroll run from ${current} to ${target}.`
      );
    }
  }

  private assertEditable(run: PayrollRunRecord): void {
    if (!EDITABLE_PAYROLL_STATUSES.has(run.status)) {
      throw new ApiError(
        409,
        'PAYROLL_RUN_LOCKED',
        `Payroll run cannot be modified while in ${run.status} status. Return it to editable status first.`
      );
    }
  }

  // ---- Runs & Lifecycle ----
  public listRuns(ctx: AuthzContext): PayrollRunRecord[] {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    return this.repo
      .listRuns(schoolId)
      .filter((r) => isSchoolWidePayroll(ctx) || !r.campusId || ctx.authorizedCampusIds?.includes(r.campusId));
  }

  public getRunDetail(ctx: AuthzContext, runId: string) {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);

    const entries = this.repo.listEntriesByRun(schoolId, runId).map(sanitizeEntryForResponse);
    const reviews = this.repo.listRunReviews(schoolId, runId);
    const reconciliations = this.repo.listReconciliations(schoolId, runId);
    const remittances = this.repo.listRemittances(schoolId, runId);
    return { run, entries, reviews, reconciliations, remittances };
  }

  public createRun(
    ctx: AuthzContext,
    input: { periodYear: number; periodMonth: number; campusId?: string | null; notes?: string }
  ): { run: PayrollRunRecord; entries: ReturnType<typeof sanitizeEntryForResponse>[] } {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    if (input.campusId) assertPayrollCampusAccess(ctx, input.campusId);

    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, input.periodYear, input.periodMonth);

    const hrLeaveMap = this.hrHooks?.getPayrollUnpaidLeaveInputs(
      schoolId,
      input.periodYear,
      input.periodMonth
    );
    const hrExitMap = this.hrHooks?.getPayrollExitSettlementInputs(
      schoolId,
      input.periodYear,
      input.periodMonth
    );

    const activeStaff = this.repo.getDb().tables.staffProfiles.filter((s) => {
      if (s.schoolId !== schoolId || s.deletedAt !== null) return false;
      if (s.status === 'INACTIVE' && !hrExitMap?.has(s.id)) return false;
      if (input.campusId && s.campusId !== input.campusId) return false;
      if (!isSchoolWidePayroll(ctx) && !ctx.authorizedCampusIds?.includes(s.campusId)) return false;
      return true;
    });

    const profilesByStaff = new Map(this.repo.listProfiles(schoolId).map((p) => [p.staffId, p]));
    const loansByStaff = new Map<string, StaffLoanRecord[]>();
    for (const loan of this.repo.listLoans(schoolId)) {
      if (loan.status !== 'ACTIVE') continue;
      const arr = loansByStaff.get(loan.staffId) ?? [];
      arr.push(loan);
      loansByStaff.set(loan.staffId, arr);
    }

    const now = new Date().toISOString();
    const runId = generateUuid();
    const runNumber = this.repo.nextRunNumber(schoolId, input.periodYear, input.periodMonth);

    const entries: PayrollEntryRecord[] = [];
    for (const staff of activeStaff) {
      const profile = profilesByStaff.get(staff.id);
      if (!profile || !profile.isActive) continue;
      const totalBaseEarnings =
        profile.basicSalaryCents +
        profile.housingAllowanceCents +
        profile.transportAllowanceCents +
        profile.otherAllowancesCents;
      if (totalBaseEarnings <= 0) continue;

      const hrLeave = hrLeaveMap?.get(staff.id);
      const hrExit = hrExitMap?.get(staff.id);
      const unpaidLeaveDays = hrLeave?.effectiveUnpaidLeaveDays ?? 0;
      const exitDate = hrExit?.exitDate ?? staff.contractEndDate ?? null;

      const proration = calculateProration({
        periodYear: input.periodYear,
        periodMonth: input.periodMonth,
        hireDate: staff.hireDate ?? null,
        exitDate,
        unpaidLeaveDays,
        basis: settings.prorationBasis,
      });

      const pBasic = prorateAmountCents(profile.basicSalaryCents, proration);
      const pHouse = prorateAmountCents(profile.housingAllowanceCents, proration);
      const pTransport = prorateAmountCents(profile.transportAllowanceCents, proration);
      const pOther = prorateAmountCents(profile.otherAllowancesCents, proration);

      const autoLineItems: CustomPayrollLineItem[] = [];
      let encashmentCents = 0;
      if (hrExit && hrExit.unusedAnnualLeaveDays > 0 && proration.totalPeriodDays > 0) {
        encashmentCents = Math.round(
          (profile.basicSalaryCents * hrExit.unusedAnnualLeaveDays) / proration.totalPeriodDays
        );
        if (encashmentCents > 0) {
          autoLineItems.push({
            id: generateUuid(),
            code: 'LEAVE_ENCASHMENT',
            label: `Leave Encashment (${hrExit.unusedAnnualLeaveDays}d)`,
            type: 'ALLOWANCE',
            amountCents: encashmentCents,
            isTaxable: true,
            isPensionable: false,
            isProratable: false,
            isPreTax: false,
            note: `Unused annual leave payout on ${hrExit.exitType.toLowerCase()} (${hrExit.exitDate})`,
          });
        }
      }

      const grossPayCents = pBasic + pHouse + pTransport + pOther + encashmentCents;
      const pensionablePayCents = pBasic + pHouse;

      const resolvedTier2Dest: NssfTier2Destination =
        profile.nssfTier2Destination === 'NSSF' || profile.nssfTier2Destination === 'RBA_SCHEME'
          ? profile.nssfTier2Destination
          : settings.nssfTier2ContractedOut
            ? 'RBA_SCHEME'
            : 'NSSF';

      const scheduledLoans = computeScheduledLoanInstallments(loansByStaff.get(staff.id) ?? []);
      const calc = calculateKenyaPayroll(
        {
          grossPayCents,
          pensionablePayCents,
          // Tier II is ALWAYS calculated; resolvedTier2Dest determines whether it is remitted to NSSF or an RBA scheme.
          nssfTier1Only: false,
          isResident: profile.isResident,
          isPrimaryEmployee: profile.isPrimaryEmployee,
          staffEmployerType: profile.staffEmployerType ?? staff.staffEmployerType ?? 'BOM',
          secondaryFlatPayeRateBps: profile.secondaryFlatPayeRateBps ?? null,
          hasDisabilityExemption: profile.hasDisabilityExemption,
          voluntaryPensionCents: profile.voluntaryPensionCents,
          employerRbaMatchCents: profile.employerRbaMatchCents,
          postRetirementMedicalFundCents: profile.postRetirementMedicalFundCents,
          mortgageInterestCents: profile.mortgageInterestCents,
          qualifyingInsurancePremiumCents: profile.qualifyingInsurancePremiumCents,
          helbDeductionCents: profile.monthlyHelbCents,
          saccoDeductionCents: profile.monthlySaccoCents,
          advanceRecoveryCents: scheduledLoans.totalCents,
        },
        rateConfig
      );

      const { firstName, lastName } = splitName(staff.fullName);
      const entryId = generateUuid();
      const verificationHash = this.storage.signVerificationHash(
        runId,
        entryId,
        calc.netPayCents,
        generateUuid()
      );

      entries.push({
        id: entryId,
        organizationId,
        schoolId,
        campusId: staff.campusId,
        runId,
        staffId: staff.id,
        userId: staff.userId ?? profile.userId ?? null,
        staffNumber: staff.staffNumber,
        fullName: staff.fullName,
        firstName,
        lastName,
        department: staff.department ?? null,
        designation: staff.designation ?? null,
        nationalIdNumber: staff.nationalIdNumber ?? '',
        kraPin: (profile.kraPinOverride || staff.kraPin || '').toUpperCase(),
        nssfNumber: this.repo.decrypt(profile.nssfNumberEncrypted) ?? '',
        shaNumber: this.repo.decrypt(profile.shaNumberEncrypted) ?? '',
        isResident: profile.isResident,
        isPrimaryEmployee: profile.isPrimaryEmployee,
        staffEmployerType: profile.staffEmployerType ?? staff.staffEmployerType ?? 'BOM',
        secondaryFlatPayeRateBps: profile.secondaryFlatPayeRateBps ?? null,
        campusAllocations:
          profile.campusAllocations && profile.campusAllocations.length > 0
            ? profile.campusAllocations
            : staff.campusAllocations && staff.campusAllocations.length > 0
              ? staff.campusAllocations
              : [{ campusId: staff.campusId, percentage: 100 }],
        hasDisabilityExemption: profile.hasDisabilityExemption,
        paymentChannel: profile.paymentChannel,
        bankCode: profile.bankCode,
        bankBranchCode: profile.bankBranchCode,
        bankAccountEncrypted: profile.bankAccountEncrypted,
        bankAccountMasked: profile.bankAccountMasked,
        mpesaPhoneEncrypted: profile.mpesaPhoneEncrypted,
        mpesaPhoneMasked: profile.mpesaPhoneMasked,
        totalPeriodDays: proration.totalPeriodDays,
        employedDays: proration.employedDays,
        unpaidLeaveDays: proration.unpaidLeaveDays,
        payableDays: proration.payableDays,
        isProrated: proration.isProrated,
        halfPaySickDays: hrLeave?.halfPaySickDays ?? 0,
        deductedLeaveRequestIds: hrLeave?.deductedLeaveRequestIds ?? [],
        leaveBreakdown: hrLeave?.breakdown ?? [],
        annualLeaveBalanceDays: hrLeave?.annualLeaveBalanceDays ?? null,
        exitCaseId: hrExit?.exitCaseId ?? null,
        leaveEncashmentDays: hrExit?.unusedAnnualLeaveDays ?? 0,
        leaveEncashmentCents: encashmentCents,
        baseBasicSalaryCents: profile.basicSalaryCents,
        baseHousingAllowanceCents: profile.housingAllowanceCents,
        baseTransportAllowanceCents: profile.transportAllowanceCents,
        baseOtherAllowancesCents: profile.otherAllowancesCents,
        proratedBasicSalaryCents: pBasic,
        proratedHousingAllowanceCents: pHouse,
        proratedTransportAllowanceCents: pTransport,
        proratedOtherAllowancesCents: pOther,
        overtimeCents: 0,
        bonusCents: 0,
        leavePayCents: 0,
        nonCashBenefitsCents: 0,
        unpaidLeaveDeductionCents: 0,
        scheduledLoanIds: scheduledLoans.items.map((l) => l.loanId),
        lineItems: autoLineItems,
        nssfTier2Destination: resolvedTier2Dest,
        ...calc,
        adjustmentNote: null,
        disbursementStatus: 'PENDING',
        bouncedAt: null,
        bouncedBy: null,
        bounceReason: null,
        reissuedAt: null,
        reissuedBy: null,
        reissueReference: null,
        payslipStatus: 'NOT_GENERATED',
        payslipStorageKey: null,
        payslipGeneratedAt: null,
        payslipTemplateVersion: null,
        payslipError: null,
        verificationHash,
        createdAt: now,
        updatedAt: now,
      });
    }

    const sum = (fn: (e: PayrollEntryRecord) => number) =>
      entries.reduce((acc, e) => acc + fn(e), 0);

    const run: PayrollRunRecord = {
      id: runId,
      organizationId,
      schoolId,
      campusId: input.campusId ?? null,
      runNumber,
      periodYear: input.periodYear,
      periodMonth: input.periodMonth,
      status: 'DRAFT',
      isReconciled: false,
      reconciledAt: null,
      reconciledBy: null,
      rateConfigId: rateConfig.id,
      prorationBasis: settings.prorationBasis,
      notes: input.notes ?? null,
      entryCount: entries.length,
      totalGrossCents: sum((e) => e.grossPayCents),
      totalTaxableCents: sum((e) => e.taxableIncomeCents),
      totalPayeCents: sum((e) => e.netPayeCents),
      totalNssfEmployeeCents: sum((e) => e.nssfTotalEmployeeCents),
      totalNssfEmployerCents: sum((e) => e.nssfTotalEmployerCents),
      totalShifCents: sum((e) => e.shifEmployeeCents),
      totalAhlEmployeeCents: sum((e) => e.housingLevyEmployeeCents),
      totalAhlEmployerCents: sum((e) => e.housingLevyEmployerCents),
      totalNitaCents: sum((e) => e.nitaEmployerLevyCents),
      totalDeductionsCents: sum((e) => e.totalDeductionsCents),
      totalNetCents: sum((e) => e.netPayCents),
      totalEmployerCostCents: sum((e) => e.totalCostToCompanyCents),
      createdBy: ctx.userId,
      submittedBy: null,
      submittedAt: null,
      returnedBy: null,
      returnedAt: null,
      returnReason: null,
      flaggedEntryIds: [],
      approvedBy: null,
      approvedAt: null,
      paidBy: null,
      paidAt: null,
      disbursementReference: null,
      voidedBy: null,
      voidedAt: null,
      voidReason: null,
      createdAt: now,
      updatedAt: now,
    };

    const review: PayrollRunReviewRecord = {
      id: generateUuid(),
      organizationId,
      schoolId,
      runId,
      action: 'CREATED',
      actorUserId: ctx.userId,
      comment: input.notes ?? `Created draft payroll run with ${entries.length} active staff profile(s).`,
      metadata: { entryCount: entries.length, rateConfigId: rateConfig.id },
      createdAt: now,
    };

    this.repo.insertRun(run, entries, review);
    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.created',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: { runNumber: run.runNumber, entryCount: run.entryCount, totalNetCents: run.totalNetCents },
      requestId: ctx.requestId,
    });
    return { run, entries: entries.map(sanitizeEntryForResponse) };
  }

  public updateEntry(
    ctx: AuthzContext,
    runId: string,
    entryId: string,
    input: Partial<Pick<PayrollEntryRecord,
      'unpaidLeaveDays' | 'overtimeCents' | 'bonusCents' | 'leavePayCents' |
      'nonCashBenefitsCents' | 'unpaidLeaveDeductionCents' | 'advanceRecoveryCents' |
      'saccoDeductionCents' | 'adjustmentNote'>>
  ) {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertEditable(run);

    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found in this run.');
    }

    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, run.periodYear, run.periodMonth);
    const nextEntry = this.computeEntryAmounts({ ...entry, ...input }, rateConfig, settings);
    if (nextEntry.netPayCents < 0) {
      throw new ApiError(400, 'NEGATIVE_NET_PAY', 'Total deductions cannot exceed gross pay for this staff member.');
    }

    const saved = this.repo.transaction(() => {
      const updated = this.repo.updateEntry(schoolId, entryId, nextEntry)!;
      const rolled = this.repo.rollupRunTotals(schoolId, runId);
      return { updated, run: rolled };
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: entry.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.entry.updated',
      entityType: 'payroll_entry',
      entityId: entry.id,
      metadata: { runId, adjustmentNote: input.adjustmentNote ?? null, netPayCents: saved.updated.netPayCents },
      requestId: ctx.requestId,
    });
    return { entry: sanitizeEntryForResponse(saved.updated), run: saved.run };
  }

  public addLineItem(
    ctx: AuthzContext,
    runId: string,
    entryId: string,
    item: Omit<CustomPayrollLineItem, 'id'>
  ) {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertEditable(run);

    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found.');
    }

    const generatedCode =
      item.code?.trim().toUpperCase() ||
      item.label
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) ||
      'CUSTOM_ITEM';
    const newItem: CustomPayrollLineItem = { ...item, code: generatedCode, id: generateUuid() };
    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, run.periodYear, run.periodMonth);
    const nextEntry = this.computeEntryAmounts(
      { ...entry, lineItems: [...entry.lineItems, newItem] },
      rateConfig,
      settings
    );
    if (nextEntry.netPayCents < 0) {
      throw new ApiError(400, 'NEGATIVE_NET_PAY', 'Adding this deduction would make net pay negative.');
    }

    const result = this.repo.transaction(() => {
      const updated = this.repo.updateEntry(schoolId, entryId, nextEntry)!;
      const rolled = this.repo.rollupRunTotals(schoolId, runId);
      return { updated, run: rolled };
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: entry.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.line_item.added',
      entityType: 'payroll_entry',
      entityId: entry.id,
      metadata: { runId, label: item.label, type: item.type, amountCents: item.amountCents },
      requestId: ctx.requestId,
    });
    return { entry: sanitizeEntryForResponse(result.updated), run: result.run };
  }

  public removeLineItem(ctx: AuthzContext, runId: string, entryId: string, itemId: string) {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertEditable(run);

    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found.');
    }
    const nextItems = entry.lineItems.filter((i) => i.id !== itemId);
    if (nextItems.length === entry.lineItems.length) {
      throw new ApiError(404, 'LINE_ITEM_NOT_FOUND', 'Custom line item not found.');
    }
    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, run.periodYear, run.periodMonth);
    const nextEntry = this.computeEntryAmounts({ ...entry, lineItems: nextItems }, rateConfig, settings);

    const result = this.repo.transaction(() => {
      const updated = this.repo.updateEntry(schoolId, entryId, nextEntry)!;
      const rolled = this.repo.rollupRunTotals(schoolId, runId);
      return { updated, run: rolled };
    });
    return { entry: sanitizeEntryForResponse(result.updated), run: result.run };
  }

  public submitRun(ctx: AuthzContext, runId: string, submissionNote?: string): PayrollRunRecord {
    assertPayrollPrepare(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertValidTransition(run.status, 'SUBMITTED');

    const entries = this.repo.listEntriesByRun(schoolId, runId);
    if (entries.length === 0) {
      throw new ApiError(400, 'EMPTY_PAYROLL_RUN', 'Cannot submit a payroll run with zero entries.');
    }
    const invalid = entries.filter((e) => {
      const missingBank = e.paymentChannel === 'BANK' && !e.bankAccountEncrypted;
      const missingMpesa = e.paymentChannel === 'MPESA' && !e.mpesaPhoneEncrypted;
      return !e.kraPin || missingBank || missingMpesa || e.netPayCents < 0;
    });
    if (invalid.length > 0) {
      throw new ApiError(
        400,
        'PAYROLL_VALIDATION_FAILED',
        `${invalid.length} staff entry(s) are missing a KRA PIN, bank/M-Pesa account, or have negative net pay.`
      );
    }

    const updated = this.repo.transitionRunStatus({
      schoolId,
      organizationId,
      runId,
      fromStatus: run.status,
      toStatus: 'SUBMITTED',
      actorUserId: ctx.userId,
      action: 'SUBMITTED',
      comment: submissionNote ?? null,
      patch: {
        submittedBy: ctx.userId,
        submittedAt: new Date().toISOString(),
        returnReason: null,
        flaggedEntryIds: [],
      },
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.submitted',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: { runNumber: run.runNumber, entryCount: entries.length, totalNetCents: updated.totalNetCents },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'payroll.run_submitted',
      occurredAt: new Date().toISOString(),
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: run.campusId,
      payload: { schoolId, runId: run.id },
    });
    return updated;
  }

  public returnRun(
    ctx: AuthzContext,
    runId: string,
    returnReason: string,
    flaggedEntryIds: string[] = []
  ): PayrollRunRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertValidTransition(run.status, 'RETURNED');

    const updated = this.repo.transitionRunStatus({
      schoolId,
      organizationId,
      runId,
      fromStatus: 'SUBMITTED',
      toStatus: 'RETURNED',
      actorUserId: ctx.userId,
      action: 'RETURNED',
      comment: returnReason,
      metadata: { flaggedEntryIds },
      patch: {
        returnedBy: ctx.userId,
        returnedAt: new Date().toISOString(),
        returnReason,
        flaggedEntryIds,
      },
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.returned',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: { returnReason, flaggedEntryIds },
      requestId: ctx.requestId,
    });
    return updated;
  }

  private buildAccrualJournalLines(
    schoolId: string,
    run: PayrollRunRecord,
    entries: PayrollEntryRecord[],
    settings: SchoolPayrollSettingsRecord
  ) {
    const sum = (fn: (e: PayrollEntryRecord) => number) =>
      entries.reduce((acc, e) => acc + fn(e), 0);

    const isRbaTier2 = (e: PayrollEntryRecord) =>
      (e.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
      'RBA_SCHEME';

    const grossCents = sum((e) => e.grossPayCents);
    const empNssf = sum((e) =>
      isRbaTier2(e) ? e.nssfTier1EmployeeCents : e.nssfTotalEmployeeCents
    );
    const emprNssf = sum((e) =>
      isRbaTier2(e) ? e.nssfTier1EmployerCents : e.nssfTotalEmployerCents
    );
    const rbaTier2Total = sum((e) =>
      isRbaTier2(e) ? e.nssfTier2EmployeeCents + e.nssfTier2EmployerCents : 0
    );
    const rbaPensionPayable =
      sum((e) => e.voluntaryPensionCents + sumPreTaxCustomDeductions(e) + e.employerRbaMatchCents) +
      rbaTier2Total;
    const emprAhl = sum((e) => e.housingLevyEmployerCents);
    const empAhl = sum((e) => e.housingLevyEmployeeCents);
    const nita = sum((e) => e.nitaEmployerLevyCents);
    const totalEmprNssfAndTier2 = sum((e) => e.nssfTotalEmployerCents);
    const emprStatutoryTotal =
      totalEmprNssfAndTier2 + emprAhl + sum((e) => e.employerRbaMatchCents) + nita;

    const netPay = sum((e) => e.netPayCents);
    const paye = sum((e) => e.netPayeCents);
    const shif = sum((e) => e.shifEmployeeCents);
    const advances = sum((e) => e.advanceRecoveryCents);
    const thirdParty = sum(
      (e) =>
        e.helbDeductionCents +
        e.saccoDeductionCents +
        e.postRetirementMedicalFundCents +
        e.otherPostTaxDeductionsCents
    );

    const campusNameById = new Map(
      this.repo
        .getDb()
        .tables.campuses.filter((c) => c.schoolId === schoolId && c.deletedAt === null)
        .map((c) => [c.id, c.name])
    );
    const allocateByCampus = (amountCents: number, entry: PayrollEntryRecord, map: Map<string, number>) => {
      if (amountCents <= 0) return;
      const allocs =
        entry.campusAllocations && entry.campusAllocations.length > 0
          ? entry.campusAllocations
          : [{ campusId: entry.campusId || run.campusId || '', percentage: 100 }];
      let allocated = 0;
      let largestCampusId = allocs[0].campusId;
      let largestPct = -1;
      const shares: Array<{ campusId: string; cents: number }> = [];
      for (const a of allocs) {
        if (a.percentage > largestPct) {
          largestPct = a.percentage;
          largestCampusId = a.campusId;
        }
        const share = Math.round((amountCents * a.percentage) / 100);
        shares.push({ campusId: a.campusId, cents: share });
        allocated += share;
      }
      const remainder = amountCents - allocated;
      if (remainder !== 0) {
        const target = shares.find((s) => s.campusId === largestCampusId) ?? shares[0];
        target.cents += remainder;
      }
      for (const s of shares) {
        if (s.cents <= 0) continue;
        const key = s.campusId || run.campusId || '';
        map.set(key, (map.get(key) ?? 0) + s.cents);
      }
    };

    const grossByCampus = new Map<string, number>();
    const emprStatByCampus = new Map<string, number>();
    for (const e of entries) {
      allocateByCampus(e.grossPayCents, e, grossByCampus);
      const eEmprStat =
        e.nssfTotalEmployerCents +
        e.housingLevyEmployerCents +
        e.employerRbaMatchCents +
        e.nitaEmployerLevyCents;
      allocateByCampus(eEmprStat, e, emprStatByCampus);
    }

    const grossLines = Array.from(grossByCampus.entries()).map(([cid, cents]) => ({
      accountCode: '5100',
      debitCents: cents,
      creditCents: 0,
      campusId: cid || run.campusId,
      description:
        grossByCampus.size > 1
          ? `Gross salaries & allowances (${campusNameById.get(cid) ?? 'Campus'})`
          : 'Gross salaries & allowances',
    }));

    const emprStatLines = Array.from(emprStatByCampus.entries()).map(([cid, cents]) => ({
      accountCode: '5110',
      debitCents: cents,
      creditCents: 0,
      campusId: cid || run.campusId,
      description:
        emprStatByCampus.size > 1
          ? `Employer NSSF/AHL/RBA/NITA (${campusNameById.get(cid) ?? 'Campus'})`
          : 'Employer NSSF/AHL/RBA/NITA',
    }));

    void grossCents;
    return [
      ...grossLines,
      ...(emprStatutoryTotal > 0 ? emprStatLines : []),
      ...(netPay > 0 ? [{ accountCode: '2110', debitCents: 0, creditCents: netPay, description: 'Net salaries payable' }] : []),
      ...(paye > 0 ? [{ accountCode: '2120', debitCents: 0, creditCents: paye, description: 'PAYE payable' }] : []),
      ...(empAhl + emprAhl > 0 ? [{ accountCode: '2125', debitCents: 0, creditCents: empAhl + emprAhl, description: 'AHL payable' }] : []),
      ...(empNssf + emprNssf > 0 ? [{ accountCode: '2130', debitCents: 0, creditCents: empNssf + emprNssf, description: 'NSSF payable' }] : []),
      ...(shif > 0 ? [{ accountCode: '2135', debitCents: 0, creditCents: shif, description: 'SHA/SHIF payable' }] : []),
      ...(rbaPensionPayable > 0 ? [{ accountCode: '2140', debitCents: 0, creditCents: rbaPensionPayable, description: 'RBA pension payable' }] : []),
      ...(nita > 0 ? [{ accountCode: '2145', debitCents: 0, creditCents: nita, description: 'NITA levy payable' }] : []),
      ...(advances > 0 ? [{ accountCode: '1250', debitCents: 0, creditCents: advances, description: 'Staff advance/loan recovery' }] : []),
      ...(thirdParty > 0 ? [{ accountCode: '2150', debitCents: 0, creditCents: thirdParty, description: 'HELB, Sacco & other deductions' }] : []),
    ];
  }

  public approveRun(ctx: AuthzContext, runId: string, approvalNote?: string): PayrollRunRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertValidTransition(run.status, 'APPROVED');

    const settings = this.repo.getSettings(schoolId, organizationId);
    if (settings.enforcePayrollMakerChecker && run.submittedBy === ctx.userId) {
      throw new ApiError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Maker-checker policy prohibits approving a payroll run that you submitted.'
      );
    }

    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const now = new Date().toISOString();

    const updated = this.repo.transaction(() => {
      const transitioned = this.repo.transitionRunStatus({
        schoolId,
        organizationId,
        runId,
        fromStatus: 'SUBMITTED',
        toStatus: 'APPROVED',
        actorUserId: ctx.userId,
        action: 'APPROVED',
        comment: approvalNote ?? null,
        patch: { approvedBy: ctx.userId, approvedAt: now },
      });

      // Synchronous atomic GL accrual journal posting
      if (this.postLedgerJournal && entries.length > 0) {
        const lines = this.buildAccrualJournalLines(schoolId, run, entries, settings);

        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: run.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'PAYROLL_ACCRUAL',
          sourceId: run.id,
          idempotencyKey: `payroll:accrual:${run.id}`,
          reference: run.runNumber,
          description: `Payroll accrual for ${run.runNumber} (${run.periodYear}-${String(run.periodMonth).padStart(2, '0')})`,
          actorUserId: ctx.userId,
          lines,
        });
      }

      // Lock approved unpaid/half-pay leave requests & settle exit encashment cases
      if (this.hrHooks) {
        const leaveIds = entries.flatMap((e) => e.deductedLeaveRequestIds ?? []);
        if (leaveIds.length > 0) {
          this.hrHooks.lockLeaveRequestsInPayrollRun(schoolId, leaveIds, run.id);
        }
        const exitStaffIds = entries.filter((e) => Boolean(e.exitCaseId)).map((e) => e.staffId);
        if (exitStaffIds.length > 0) {
          this.hrHooks.markExitCasesSettledInPayroll(schoolId, exitStaffIds, run.id, ctx.userId);
        }
      }

      return transitioned;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.approved',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: {
        totalGrossCents: updated.totalGrossCents,
        totalNetCents: updated.totalNetCents,
        totalEmployerCostCents: updated.totalEmployerCostCents,
      },
      requestId: ctx.requestId,
    });
    return updated;
  }

  public markRunPaid(
    ctx: AuthzContext,
    runId: string,
    disbursementReference: string,
    paidAt?: string
  ): PayrollRunRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertValidTransition(run.status, 'PAID');

    const timestamp = paidAt ?? new Date().toISOString();
    const entries = this.repo.listEntriesByRun(schoolId, runId);

    const updated = this.repo.transaction(() => {
      const transitioned = this.repo.transitionRunStatus({
        schoolId,
        organizationId,
        runId,
        fromStatus: 'APPROVED',
        toStatus: 'PAID',
        actorUserId: ctx.userId,
        action: 'PAID',
        comment: `Disbursement ref: ${disbursementReference}`,
        patch: {
          paidBy: ctx.userId,
          paidAt: timestamp,
          disbursementReference,
        },
      });

      // Mark entries DISBURSED and queue payslip PDF generation ONLY after PAID
      for (const entry of entries) {
        this.repo.updateEntry(schoolId, entry.id, {
          disbursementStatus: 'DISBURSED',
          payslipStatus: 'QUEUED',
        });

        // Decrement active declining-balance loan/advance records atomically
        if (entry.advanceRecoveryCents > 0 && entry.scheduledLoanIds.length > 0) {
          let remaining = entry.advanceRecoveryCents;
          for (const loanId of entry.scheduledLoanIds) {
            if (remaining <= 0) break;
            const loan = this.repo.findLoanById(schoolId, loanId);
            if (!loan || loan.status !== 'ACTIVE') continue;
            const step = applyLoanRepayment(loan, Math.min(remaining, loan.monthlyInstallmentCents));
            if (step.appliedCents > 0) {
              this.repo.updateLoan(schoolId, loan.id, {
                remainingBalanceCents: step.updatedLoan.remainingBalanceCents,
                status: step.updatedLoan.status,
              });
              this.repo.insertLoanRepayment({
                id: generateUuid(),
                organizationId,
                schoolId,
                loanId: loan.id,
                payrollRunId: run.id,
                payrollEntryId: entry.id,
                amountCents: step.appliedCents,
                balanceBeforeCents: step.balanceBeforeCents,
                balanceAfterCents: step.balanceAfterCents,
                recordedAt: timestamp,
              });
              remaining -= step.appliedCents;
            }
          }
        }
      }

      // Synchronous atomic GL payment journal posting
      if (this.postLedgerJournal && transitioned.totalNetCents > 0) {
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: run.campusId,
          entryDate: timestamp.slice(0, 10),
          sourceType: 'PAYROLL_PAYMENT',
          sourceId: run.id,
          idempotencyKey: `payroll:payment:${run.id}`,
          reference: disbursementReference,
          description: `Payroll disbursement ${run.runNumber} (ref: ${disbursementReference})`,
          actorUserId: ctx.userId,
          lines: [
            { accountCode: '2110', debitCents: transitioned.totalNetCents, creditCents: 0, description: 'Settle net salaries payable' },
            { accountCode: '1110', debitCents: 0, creditCents: transitioned.totalNetCents, description: `Disbursement ${disbursementReference}` },
          ],
        });
      }

      return transitioned;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.paid',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: { disbursementReference, totalNetCents: updated.totalNetCents },
      requestId: ctx.requestId,
    });
    // Async PDF payslip queueing only (non-critical; financial journals already committed)
    this.events.emit({
      name: 'payroll.run_paid',
      occurredAt: timestamp,
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: run.campusId,
      payload: { schoolId, runId: run.id },
    });
    return updated;
  }

  public voidRun(ctx: AuthzContext, runId: string, voidReason: string): PayrollRunRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    this.assertValidTransition(run.status, 'VOIDED');

    const previousStatus = run.status;
    const settings = this.repo.getSettings(schoolId, organizationId);
    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const now = new Date().toISOString();

    const updated = this.repo.transaction(() => {
      const transitioned = this.repo.transitionRunStatus({
        schoolId,
        organizationId,
        runId,
        fromStatus: previousStatus,
        toStatus: 'VOIDED',
        actorUserId: ctx.userId,
        action: 'VOIDED',
        comment: voidReason,
        patch: { voidedBy: ctx.userId, voidedAt: now, voidReason },
      });
      for (const entry of entries) {
        if (entry.payslipStorageKey) {
          this.storage.deletePdf(entry.payslipStorageKey);
        }
        this.repo.updateEntry(schoolId, entry.id, {
          payslipStatus: 'REVOKED',
          payslipStorageKey: null,
        });
      }

      if (previousStatus === 'APPROVED' && this.postLedgerJournal && entries.length > 0) {
        const accrualLines = this.buildAccrualJournalLines(schoolId, run, entries, settings);
        const reversedLines = accrualLines.map((line) => ({
          ...line,
          debitCents: line.creditCents,
          creditCents: line.debitCents,
          description: `VOID REVERSAL: ${line.description}`,
        }));
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: run.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'REVERSAL',
          sourceId: run.id,
          idempotencyKey: `payroll:void:${run.id}`,
          reference: run.runNumber,
          description: `Payroll void reversal for ${run.runNumber}: ${voidReason}`,
          actorUserId: ctx.userId,
          lines: reversedLines,
        });
      }

      if (this.hrHooks) {
        this.hrHooks.releaseLeaveRequestsForVoidedRun(schoolId, run.id);
        this.hrHooks.releaseExitCasesForVoidedRun(schoolId, run.id);
      }

      return transitioned;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.voided',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: {
        previousStatus,
        voidReason,
        glAccrualReversed: previousStatus === 'APPROVED' && entries.length > 0,
      },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'payroll.run_voided',
      occurredAt: now,
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: run.campusId,
      payload: { schoolId, runId: run.id, previousStatus },
    });
    return updated;
  }

  // ---- Staff Self-Service ----
  public listMyPayslips(ctx: AuthzContext, viewAsStaffId?: string | null) {
    const { schoolId } = requireSchoolContext(ctx);
    const subject = resolveEffectiveStaffSubject(this.repo.getDb(), ctx, viewAsStaffId);
    const paidRunIds = new Map(
      this.repo
        .listRuns(schoolId)
        .filter((r) => r.status === 'PAID')
        .map((r) => [r.id, r])
    );

    const mine = this.repo.store.entries
      .filter((e) => {
        if (e.schoolId !== schoolId) return false;
        if (e.userId !== subject.userId) return false;
        if (!paidRunIds.has(e.runId)) return false;
        return e.payslipStatus === 'GENERATED';
      })
      .map((e) => {
        const run = paidRunIds.get(e.runId)!;
        return {
          entryId: e.id,
          runId: run.id,
          runNumber: run.runNumber,
          periodYear: run.periodYear,
          periodMonth: run.periodMonth,
          paidAt: run.paidAt,
          staffNumber: e.staffNumber,
          fullName: e.fullName,
          designation: e.designation,
          department: e.department,
          staffEmployerType: e.staffEmployerType ?? 'BOM',
          isPrimaryEmployee: e.isPrimaryEmployee,
          paymentChannel: e.paymentChannel,
          bankAccountMasked: e.bankAccountMasked,
          mpesaPhoneMasked: e.mpesaPhoneMasked,
          // Earnings breakdown
          payableDays: e.payableDays,
          totalPeriodDays: e.totalPeriodDays,
          unpaidLeaveDays: e.unpaidLeaveDays,
          halfPaySickDays: e.halfPaySickDays ?? 0,
          annualLeaveBalanceDays: e.annualLeaveBalanceDays ?? null,
          leaveEncashmentDays: e.leaveEncashmentDays ?? 0,
          leaveEncashmentCents: e.leaveEncashmentCents ?? 0,
          proratedBasicSalaryCents: e.proratedBasicSalaryCents,
          proratedHousingAllowanceCents: e.proratedHousingAllowanceCents,
          proratedTransportAllowanceCents: e.proratedTransportAllowanceCents,
          proratedOtherAllowancesCents: e.proratedOtherAllowancesCents,
          overtimeCents: e.overtimeCents,
          bonusCents: e.bonusCents,
          leavePayCents: e.leavePayCents,
          nonCashBenefitsCents: e.nonCashBenefitsCents,
          excessEmployerPensionBenefitCents: e.excessEmployerPensionBenefitCents ?? 0,
          lineItems: e.lineItems ?? [],
          grossPayCents: e.grossPayCents,
          // Tax & statutory breakdown
          taxableIncomeCents: e.taxableIncomeCents,
          grossPayeCents: e.grossPayeCents,
          personalReliefCents: e.personalReliefCents,
          insuranceReliefCents: e.insuranceReliefCents,
          netPayeCents: e.netPayeCents,
          nssfTotalEmployeeCents: e.nssfTotalEmployeeCents,
          shifEmployeeCents: e.shifEmployeeCents,
          housingLevyEmployeeCents: e.housingLevyEmployeeCents,
          totalStatutoryDeductionsCents: e.totalStatutoryDeductionsCents,
          // Voluntary & other deductions
          voluntaryPensionCents: e.voluntaryPensionCents,
          helbDeductionCents: e.helbDeductionCents,
          saccoDeductionCents: e.saccoDeductionCents,
          advanceRecoveryCents: e.advanceRecoveryCents,
          unpaidLeaveDeductionCents: e.unpaidLeaveDeductionCents,
          otherPostTaxDeductionsCents: e.otherPostTaxDeductionsCents,
          totalDeductionsCents: e.totalDeductionsCents,
          netPayCents: e.netPayCents,
          adjustmentNote: e.adjustmentNote,
          disbursementStatus: e.disbursementStatus,
          payslipStatus: e.payslipStatus,
          payslipGeneratedAt: e.payslipGeneratedAt,
          verificationHash: e.verificationHash,
        };
      })
      .sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth);

    return mine;
  }

  /**
   * Authorizes a payslip PDF download either as the owning staff member
   * (on a PAID run with GENERATED status) or as an authorized payroll reader
   * within campus scope — without mutating or forging permissions on ctx.
   */
  public resolvePayslipForDownload(
    ctx: AuthzContext,
    entryId: string,
    viewAsStaffId?: string | null
  ): {
    schoolId: string;
    staffNumber: string;
    storageKey: string;
    templateVersion: number;
    templateKey: string;
    activeTemplate: string;
  } {
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const subject = resolveEffectiveStaffSubject(this.repo.getDb(), ctx, viewAsStaffId);
    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payslip entry not found.');
    }
    const run = this.repo.findRunById(schoolId, entry.runId);
    if (!run) {
      throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    }

    const isOwner = entry.userId !== null && entry.userId === subject.userId && run.status === 'PAID';
    const isAdminReader = hasAnyPerm(ctx, ['payroll.read', 'payroll.prepare', 'payroll.approve']);

    if (!isOwner) {
      if (!isAdminReader) {
        throw new ApiError(403, 'PAYSLIP_FORBIDDEN', 'You can only download your own payslips.');
      }
      assertPayrollCampusAccess(ctx, run.campusId);
    }

    if (entry.payslipStatus !== 'GENERATED' || !entry.payslipStorageKey) {
      throw new ApiError(404, 'PAYSLIP_NOT_READY', 'Payslip PDF is not available yet.');
    }

    const settings = this.repo.getSettings(schoolId, organizationId);
    return {
      schoolId,
      staffNumber: entry.staffNumber,
      storageKey: entry.payslipStorageKey,
      templateVersion: entry.payslipTemplateVersion ?? 1,
      templateKey: entry.payslipTemplateKey ?? 'EXECUTIVE_GRID',
      activeTemplate: settings.payslipTemplate ?? 'EXECUTIVE_GRID',
    };
  }

  /**
   * Verifies that the caller can retry payslip rendering and that the entry belongs to the specified run.
   */
  public assertCanRetryPayslip(ctx: AuthzContext, runId: string, entryId: string): string {
    assertPayrollPrepare(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) {
      throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    }
    assertPayrollCampusAccess(ctx, run.campusId);
    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found in this run.');
    }
    return schoolId;
  }

  public verifyPublicPayslip(verificationHash: string) {
    const clean = verificationHash.trim();
    if (!clean || clean.length < 16 || clean.length > 128) {
      throw new ApiError(404, 'PAYSLIP_NOT_FOUND', 'No payslip matched this verification code.');
    }
    const found = this.repo.findEntryByVerificationHash(clean);
    if (!found || !this.storage.verifySignatureHex(found.verificationHash, clean)) {
      throw new ApiError(404, 'PAYSLIP_NOT_FOUND', 'No payslip matched this verification code.');
    }
    const run = this.repo.findRunById(found.schoolId, found.runId);
    const school = this.repo.getDb().tables.schools.find((s) => s.id === found.schoolId);
    const isRevoked =
      found.payslipStatus === 'REVOKED' ||
      found.disbursementStatus === 'BOUNCED' ||
      !run ||
      run.status !== 'PAID';

    return {
      status: isRevoked ? ('REVOKED' as const) : ('VALID' as const),
      verificationHash: found.verificationHash,
      schoolName: school?.name ?? 'Darasa360° School',
      staffName: found.fullName,
      staffNumber: found.staffNumber,
      period: run ? `${run.periodYear}-${String(run.periodMonth).padStart(2, '0')}` : '—',
      runNumber: run?.runNumber ?? '—',
      issuedAt: found.payslipGeneratedAt ?? run?.paidAt ?? null,
    };
  }

  // ---- Bank Account Update Requests (Self-Service & HR/Bursar Approval) ----
  private toBankChangeView(row: StaffBankChangeRequestRecord): StaffBankChangeRequestView {
    const bank = findKenyaBank(row.bankCode);
    return {
      id: row.id,
      organizationId: row.organizationId,
      schoolId: row.schoolId,
      campusId: row.campusId,
      staffId: row.staffId,
      staffNumber: row.staffNumber,
      staffName: row.staffName,
      userId: row.userId,
      paymentChannel: row.paymentChannel,
      bankCode: row.bankCode,
      bankName: bank?.shortName ?? null,
      bankBranchCode: row.bankBranchCode,
      bankAccountMasked: row.bankAccountMasked,
      mpesaPhoneMasked: row.mpesaPhoneMasked,
      previousChannel: row.previousChannel,
      previousAccountMasked: row.previousAccountMasked,
      reason: row.reason,
      status: row.status,
      reviewedBy: row.reviewedBy,
      reviewedByName: row.reviewedByName,
      reviewedAt: row.reviewedAt,
      reviewNote: row.reviewNote,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private resolveSelfStaffAndProfile(ctx: AuthzContext, viewAsStaffId?: string | null) {
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const subject = resolveEffectiveStaffSubject(this.repo.getDb(), ctx, viewAsStaffId);
    const staff = this.repo.getDb().tables.staffProfiles.find(
      (s) => s.schoolId === schoolId && s.deletedAt === null && s.userId === subject.userId
    );
    if (!staff) {
      return { organizationId, schoolId, userId: subject.userId, staff: null, profile: null };
    }
    const profile = this.repo.findProfileByStaffId(schoolId, staff.id);
    return { organizationId, schoolId, userId: subject.userId, staff, profile };
  }

  public getMyBankChangeOverview(ctx: AuthzContext, viewAsStaffId?: string | null) {
    const { schoolId, userId, staff, profile } = this.resolveSelfStaffAndProfile(ctx, viewAsStaffId);
    if (!staff) {
      return { linked: false, currentPayment: null, requests: [] as StaffBankChangeRequestView[] };
    }
    const bank = findKenyaBank(profile?.bankCode);
    const requests = this.repo
      .listBankChangeRequests(schoolId)
      .filter((r) => r.staffId === staff.id && r.userId === userId)
      .map((r) => this.toBankChangeView(r));
    return {
      linked: true,
      currentPayment: profile
        ? {
            paymentChannel: profile.paymentChannel,
            bankCode: profile.bankCode,
            bankName: bank?.shortName ?? null,
            bankBranchCode: profile.bankBranchCode,
            bankAccountMasked: profile.bankAccountMasked,
            mpesaPhoneMasked: profile.mpesaPhoneMasked,
          }
        : null,
      requests,
    };
  }

  public submitMyBankChangeRequest(
    ctx: AuthzContext,
    input: {
      paymentChannel: 'BANK' | 'MPESA';
      bankCode?: string | null;
      bankBranchCode?: string | null;
      bankAccountNumber?: string | null;
      mpesaPhone?: string | null;
      reason: string;
    }
  ): StaffBankChangeRequestView {
    const { organizationId, schoolId, staff, profile } = this.resolveSelfStaffAndProfile(ctx);
    if (!staff) {
      throw new ApiError(
        404,
        'STAFF_PROFILE_NOT_LINKED',
        'No active staff profile is linked to your account in this school.'
      );
    }

    let bankCode: string | null = null;
    let bankBranchCode: string | null = null;
    let bankAccountEncrypted: string | null = null;
    let bankAccountMasked: string | null = null;
    let mpesaPhoneEncrypted: string | null = null;
    let mpesaPhoneMasked: string | null = null;

    if (input.paymentChannel === 'BANK') {
      const cleanCode = (input.bankCode ?? '').trim();
      const cleanAccount = (input.bankAccountNumber ?? '').replace(/\s+/g, '');
      if (!cleanCode || !cleanAccount) {
        throw new ApiError(400, 'INVALID_BANK_DETAILS', 'Bank and account number are required.');
      }
      validateKenyaBankAccount(cleanCode, cleanAccount);
      bankCode = cleanCode;
      bankBranchCode = (input.bankBranchCode ?? '').trim() || findKenyaBank(cleanCode)?.defaultBranchCode || null;
      bankAccountEncrypted = this.repo.encrypt(cleanAccount);
      bankAccountMasked = maskTail(cleanAccount, 4);
    } else {
      const cleanPhone = (input.mpesaPhone ?? '').replace(/[\s-]/g, '');
      if (!/^(?:\+?254|0)(?:7|1)\d{8}$/.test(cleanPhone)) {
        throw new ApiError(400, 'INVALID_MPESA_PHONE', 'Enter a valid Kenyan M-Pesa phone number (07XX or 01XX).');
      }
      const normalized = cleanPhone.startsWith('0')
        ? `+254${cleanPhone.slice(1)}`
        : cleanPhone.startsWith('254')
          ? `+${cleanPhone}`
          : cleanPhone;
      mpesaPhoneEncrypted = this.repo.encrypt(normalized);
      mpesaPhoneMasked = maskTail(normalized, 4);
    }

    const now = new Date().toISOString();
    const record: StaffBankChangeRequestRecord = {
      id: generateUuid(),
      organizationId,
      schoolId,
      campusId: staff.campusId,
      staffId: staff.id,
      staffNumber: staff.staffNumber,
      staffName: staff.fullName,
      userId: ctx.userId,
      paymentChannel: input.paymentChannel,
      bankCode,
      bankBranchCode,
      bankAccountEncrypted,
      bankAccountMasked,
      mpesaPhoneEncrypted,
      mpesaPhoneMasked,
      previousChannel: profile?.paymentChannel ?? null,
      previousAccountMasked:
        profile?.paymentChannel === 'MPESA'
          ? profile.mpesaPhoneMasked ?? null
          : profile?.bankAccountMasked ?? null,
      reason: input.reason.trim(),
      status: 'PENDING',
      reviewedBy: null,
      reviewedByName: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.insertBankChangeRequest(record);
    this.audit.record({
      organizationId,
      schoolId,
      campusId: staff.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.bank_change.requested',
      entityType: 'staff_bank_change_request',
      entityId: record.id,
      metadata: {
        staffId: staff.id,
        paymentChannel: record.paymentChannel,
        bankCode: record.bankCode,
        accountMasked: record.bankAccountMasked ?? record.mpesaPhoneMasked,
      },
      requestId: ctx.requestId,
    });
    return this.toBankChangeView(record);
  }

  public listBankChangeRequests(
    ctx: AuthzContext,
    status?: string
  ): StaffBankChangeRequestView[] {
    assertPayrollRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    return this.repo
      .listBankChangeRequests(schoolId)
      .filter((r) => isSchoolWidePayroll(ctx) || ctx.authorizedCampusIds?.includes(r.campusId))
      .filter((r) => !status || status === 'ALL' || r.status === status)
      .map((r) => this.toBankChangeView(r));
  }

  public reviewBankChangeRequest(
    ctx: AuthzContext,
    requestId: string,
    input: { decision: 'APPROVE' | 'REJECT'; reviewNote?: string }
  ): StaffBankChangeRequestView {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const reqRow = this.repo.findBankChangeRequestById(schoolId, requestId);
    if (!reqRow) {
      throw new ApiError(404, 'BANK_CHANGE_REQUEST_NOT_FOUND', 'Bank update request not found.');
    }
    assertPayrollCampusAccess(ctx, reqRow.campusId);
    if (reqRow.status !== 'PENDING') {
      throw new ApiError(409, 'REQUEST_ALREADY_REVIEWED', `This request has already been ${reqRow.status.toLowerCase()}.`);
    }

    const settings = this.repo.getSettings(schoolId, organizationId);
    if (settings.enforcePayrollMakerChecker && reqRow.userId === ctx.userId) {
      throw new ApiError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'You cannot approve or reject your own bank account update request.'
      );
    }

    const now = new Date().toISOString();
    const nextStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';

    const updated = this.repo.transaction(() => {
      if (nextStatus === 'APPROVED') {
        const staff = this.repo.getDb().tables.staffProfiles.find(
          (s) => s.schoolId === schoolId && s.id === reqRow.staffId && s.deletedAt === null
        );
        if (!staff) {
          throw new ApiError(404, 'STAFF_NOT_FOUND', 'Associated staff profile was not found.');
        }
        const existingProfile = this.repo.findProfileByStaffId(schoolId, reqRow.staffId);
        const nextProfile: StaffPayrollProfileRecord = existingProfile
          ? {
              ...existingProfile,
              paymentChannel: reqRow.paymentChannel,
              ...(reqRow.paymentChannel === 'BANK'
                ? {
                    bankCode: reqRow.bankCode,
                    bankBranchCode: reqRow.bankBranchCode,
                    bankAccountEncrypted: reqRow.bankAccountEncrypted,
                    bankAccountMasked: reqRow.bankAccountMasked,
                  }
                : {
                    mpesaPhoneEncrypted: reqRow.mpesaPhoneEncrypted,
                    mpesaPhoneMasked: reqRow.mpesaPhoneMasked,
                  }),
              updatedBy: ctx.userId,
              updatedAt: now,
            }
          : {
              id: generateUuid(),
              organizationId,
              schoolId,
              campusId: staff.campusId,
              staffId: staff.id,
              userId: staff.userId ?? reqRow.userId,
              basicSalaryCents: 0,
              housingAllowanceCents: 0,
              transportAllowanceCents: 0,
              otherAllowancesCents: 0,
              isResident: true,
              isPrimaryEmployee: true,
              staffEmployerType: staff.staffEmployerType ?? 'BOM',
              secondaryFlatPayeRateBps: null,
              campusAllocations: staff.campusAllocations,
              hasDisabilityExemption: false,
              disabilityCertificateRef: null,
              nssfNumberEncrypted: null,
              nssfNumberMasked: null,
              shaNumberEncrypted: null,
              shaNumberMasked: null,
              helbAccountEncrypted: null,
              helbAccountMasked: null,
              kraPinOverride: null,
              paymentChannel: reqRow.paymentChannel,
              bankCode: reqRow.bankCode,
              bankBranchCode: reqRow.bankBranchCode,
              bankAccountEncrypted: reqRow.bankAccountEncrypted,
              bankAccountMasked: reqRow.bankAccountMasked,
              mpesaPhoneEncrypted: reqRow.mpesaPhoneEncrypted,
              mpesaPhoneMasked: reqRow.mpesaPhoneMasked,
              voluntaryPensionCents: 0,
              employerRbaMatchCents: 0,
              nssfTier2Destination: 'SCHOOL_DEFAULT',
              postRetirementMedicalFundCents: 0,
              mortgageInterestCents: 0,
              qualifyingInsurancePremiumCents: 0,
              monthlyHelbCents: 0,
              monthlySaccoCents: 0,
              isActive: false,
              updatedBy: ctx.userId,
              createdAt: now,
              updatedAt: now,
            };
        this.repo.upsertProfile(nextProfile);
      }

      return this.repo.updateBankChangeRequest(schoolId, requestId, {
        status: nextStatus,
        reviewedBy: ctx.userId,
        reviewedByName: ctx.fullName || ctx.email,
        reviewedAt: now,
        reviewNote: input.reviewNote?.trim() || null,
      })!;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: reqRow.campusId,
      actorUserId: ctx.userId,
      action:
        nextStatus === 'APPROVED'
          ? 'payroll.bank_change.approved'
          : 'payroll.bank_change.rejected',
      entityType: 'staff_bank_change_request',
      entityId: updated.id,
      metadata: {
        staffId: reqRow.staffId,
        paymentChannel: reqRow.paymentChannel,
        accountMasked: reqRow.bankAccountMasked ?? reqRow.mpesaPhoneMasked,
        reviewNote: updated.reviewNote,
      },
      requestId: ctx.requestId,
    });
    return this.toBankChangeView(updated);
  }
}
