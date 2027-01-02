import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import { generateBankEftCsv, type EftExportResult } from './engines/export.engine.ts';
import type { PayrollRepository } from './payroll.repository.ts';
import { assertPayrollApprove, assertPayrollCampusAccess, assertPayrollRead } from './payroll.service.ts';
import type { PayrollStorageService } from './payroll-storage.ts';
import type { BankEftTemplate, PayrollEntryRecord } from './payroll.types.ts';

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

export class PayrollDisbursementService {
  constructor(
    private readonly repo: PayrollRepository,
    private readonly storage: PayrollStorageService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown
  ) {}

  /**
   * Generates a CRLF, formula-safe bank EFT/RTGS batch CSV.
   * Only permitted once a run is APPROVED or PAID (or bounced reissues).
   */
  public exportBankEftCsv(
    ctx: AuthzContext,
    runId: string,
    template: BankEftTemplate
  ): EftExportResult {
    assertPayrollRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);

    if (run.status !== 'APPROVED' && run.status !== 'PAID') {
      throw new ApiError(
        409,
        'EFT_EXPORT_LOCKED',
        `Bank disbursement files can only be exported for APPROVED or PAID runs (current: ${run.status}).`
      );
    }

    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, run.periodYear, run.periodMonth);
    const entries = this.repo.listEntriesByRun(schoolId, runId).filter((e) => e.netPayCents > 0);

    const rows = entries.map((entry) => {
      const decrypted =
        entry.paymentChannel === 'MPESA'
          ? this.repo.decrypt(entry.mpesaPhoneEncrypted) ?? ''
          : this.repo.decrypt(entry.bankAccountEncrypted) ?? '';
      return { entry, decryptedAccountOrPhone: decrypted };
    });

    const result = generateBankEftCsv({
      template,
      sourceBankCode: settings.defaultBankCode || '01',
      periodYear: run.periodYear,
      periodMonth: run.periodMonth,
      runNumber: run.runNumber,
      rtgsThresholdCents: rateConfig.rtgsThresholdCents,
      rows,
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.eft.exported',
      entityType: 'payroll_run',
      entityId: run.id,
      metadata: {
        template,
        filename: result.filename,
        recordCount: result.recordCount,
        rtgsCount: result.rtgsCount,
        totalNetCents: result.totalNetCents,
      },
      requestId: ctx.requestId,
    });

    return result;
  }

  /**
   * Flags a disbursed entry as BOUNCED:
   * - Deletes generated payslip PDF & marks payslipStatus = REVOKED
   * - Posts balanced GL reversal: DR 1110 Bank / CR 2115 Unclaimed/Returned Salaries Clearing
   */
  public markEntryBounced(
    ctx: AuthzContext,
    runId: string,
    entryId: string,
    reasonOrInput:
      | string
      | { reason: string; bankReturnReference?: string | null; bouncedAt?: string }
  ): Omit<PayrollEntryRecord, 'bankAccountEncrypted' | 'mpesaPhoneEncrypted'> {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    if (run.status !== 'PAID') {
      throw new ApiError(409, 'RUN_NOT_PAID', 'Only entries on a PAID payroll run can be marked as bounced.');
    }

    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found.');
    }
    if (entry.disbursementStatus === 'BOUNCED') {
      throw new ApiError(409, 'ALREADY_BOUNCED', 'This entry is already marked as bounced.');
    }

    const reason = typeof reasonOrInput === 'string' ? reasonOrInput : reasonOrInput.reason;
    const bankReturnReference =
      typeof reasonOrInput === 'string' ? null : (reasonOrInput.bankReturnReference ?? null);
    const now =
      (typeof reasonOrInput === 'string' ? undefined : reasonOrInput.bouncedAt) ??
      new Date().toISOString();

    const updated = this.repo.transaction(() => {
      if (entry.payslipStorageKey) {
        this.storage.deletePdf(entry.payslipStorageKey);
      }

      const saved = this.repo.updateEntry(schoolId, entryId, {
        disbursementStatus: 'BOUNCED',
        bouncedAt: now,
        bouncedBy: ctx.userId,
        bounceReason: reason,
        bankReturnReference,
        payslipStatus: 'REVOKED',
        payslipStorageKey: null,
        payslipError: null,
      })!;

      if (this.postLedgerJournal && saved.netPayCents > 0) {
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: saved.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'PAYROLL_BOUNCE',
          sourceId: saved.id,
          idempotencyKey: `payroll:bounce:${saved.id}:${now.slice(0, 10)}:${generateUuid().slice(0, 8)}`,
          reference: bankReturnReference ?? run.runNumber,
          description: `Bounced salary return for ${saved.fullName} (${saved.staffNumber}): ${reason}`,
          actorUserId: ctx.userId,
          lines: [
            { accountCode: '1110', debitCents: saved.netPayCents, creditCents: 0, description: 'Bank return of bounced salary' },
            { accountCode: '2115', debitCents: 0, creditCents: saved.netPayCents, description: 'Returned salaries clearing liability' },
          ],
        });
      }

      this.repo.appendReview({
        id: generateUuid(),
        organizationId,
        schoolId,
        runId: run.id,
        action: 'RETURNED',
        actorUserId: ctx.userId,
        comment: `Entry bounced for ${saved.fullName}: ${reason}`,
        metadata: { entryId: saved.id, event: 'ENTRY_BOUNCED', bankReturnReference },
        createdAt: now,
      });

      return saved;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.entry.bounced',
      entityType: 'payroll_entry',
      entityId: updated.id,
      metadata: { runId, reason, bankReturnReference, netPayCents: updated.netPayCents },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'payroll.entry_bounced',
      occurredAt: now,
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: updated.campusId,
      payload: { schoolId, runId, entryId: updated.id },
    });

    const { bankAccountEncrypted: _b, mpesaPhoneEncrypted: _m, ...safe } = updated;
    return safe;
  }

  /**
   * Reissues payment for a BOUNCED entry:
   * - Optionally refreshes bank/M-Pesa destination from the updated staff payroll profile (default: true)
   * - Assigns fresh verificationHash (invalidating prior QR)
   * - Marks disbursementStatus = REISSUED, payslipStatus = QUEUED
   * - Posts balanced GL clearing entry: DR 2115 Returned Salaries Clearing / CR 1110 Bank
   * - Emits payroll.entry_reissued so PayslipWorker regenerates the PDF
   */
  public reissueEntryPayment(
    ctx: AuthzContext,
    runId: string,
    entryId: string,
    refOrInput:
      | string
      | {
          reissueReference: string;
          reissuedAt?: string;
          useUpdatedProfileBankDetails?: boolean;
        }
  ): Omit<PayrollEntryRecord, 'bankAccountEncrypted' | 'mpesaPhoneEncrypted'> {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    if (run.status !== 'PAID') {
      throw new ApiError(409, 'RUN_NOT_PAID', 'Reissue is only valid on a PAID payroll run.');
    }

    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry || entry.runId !== runId) {
      throw new ApiError(404, 'PAYROLL_ENTRY_NOT_FOUND', 'Payroll entry not found.');
    }
    if (entry.disbursementStatus !== 'BOUNCED') {
      throw new ApiError(409, 'ENTRY_NOT_BOUNCED', 'Only BOUNCED entries can be reissued.');
    }

    const reissueReference =
      typeof refOrInput === 'string' ? refOrInput : refOrInput.reissueReference;
    const useUpdatedProfileBankDetails =
      typeof refOrInput === 'string' ? true : (refOrInput.useUpdatedProfileBankDetails ?? true);
    const now =
      (typeof refOrInput === 'string' ? undefined : refOrInput.reissuedAt) ??
      new Date().toISOString();

    let destinationPatch: Partial<PayrollEntryRecord> = {
      paymentChannel: entry.paymentChannel,
      bankCode: entry.bankCode,
      bankBranchCode: entry.bankBranchCode,
      bankAccountEncrypted: entry.bankAccountEncrypted,
      bankAccountMasked: entry.bankAccountMasked,
      mpesaPhoneEncrypted: entry.mpesaPhoneEncrypted,
      mpesaPhoneMasked: entry.mpesaPhoneMasked,
    };

    if (useUpdatedProfileBankDetails) {
      const profile = this.repo.findProfileByStaffId(schoolId, entry.staffId);
      if (profile) {
        destinationPatch =
          profile.paymentChannel === 'MPESA'
            ? {
                paymentChannel: 'MPESA',
                bankCode: null,
                bankBranchCode: null,
                bankAccountEncrypted: null,
                bankAccountMasked: null,
                mpesaPhoneEncrypted: profile.mpesaPhoneEncrypted,
                mpesaPhoneMasked: profile.mpesaPhoneMasked,
              }
            : {
                paymentChannel: 'BANK',
                bankCode: profile.bankCode,
                bankBranchCode: profile.bankBranchCode,
                bankAccountEncrypted: profile.bankAccountEncrypted,
                bankAccountMasked: profile.bankAccountMasked,
                mpesaPhoneEncrypted: null,
                mpesaPhoneMasked: null,
              };
      }
    }

    const hasDestination =
      destinationPatch.paymentChannel === 'MPESA'
        ? Boolean(destinationPatch.mpesaPhoneEncrypted)
        : Boolean(destinationPatch.bankAccountEncrypted);
    if (!hasDestination) {
      throw new ApiError(
        400,
        'MISSING_PAYOUT_DESTINATION',
        'Staff member must have a valid bank account or M-Pesa phone before reissuing payment.'
      );
    }

    const newHash = this.storage.signVerificationHash(
      run.id,
      entry.id,
      entry.netPayCents,
      generateUuid()
    );

    const updated = this.repo.transaction(() => {
      const saved = this.repo.updateEntry(schoolId, entryId, {
        ...destinationPatch,
        disbursementStatus: 'REISSUED',
        reissuedAt: now,
        reissuedBy: ctx.userId,
        reissueReference,
        payslipStatus: 'QUEUED',
        payslipStorageKey: null,
        payslipGeneratedAt: null,
        payslipError: null,
        verificationHash: newHash,
      })!;

      if (this.postLedgerJournal && saved.netPayCents > 0) {
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: saved.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'PAYROLL_REISSUE',
          sourceId: saved.id,
          idempotencyKey: `payroll:reissue:${saved.id}:${reissueReference}`,
          reference: reissueReference,
          description: `Reissued salary payment for ${saved.fullName} (ref: ${reissueReference})`,
          actorUserId: ctx.userId,
          lines: [
            { accountCode: '2115', debitCents: saved.netPayCents, creditCents: 0, description: 'Clear returned salary liability' },
            { accountCode: '1110', debitCents: 0, creditCents: saved.netPayCents, description: `Reissue ${reissueReference}` },
          ],
        });
      }

      return saved;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.entry.reissued',
      entityType: 'payroll_entry',
      entityId: updated.id,
      metadata: {
        runId,
        reissueReference,
        useUpdatedProfileBankDetails,
        paymentChannel: updated.paymentChannel,
        destinationMasked:
          updated.paymentChannel === 'MPESA' ? updated.mpesaPhoneMasked : updated.bankAccountMasked,
        netPayCents: updated.netPayCents,
      },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'payroll.entry_reissued',
      occurredAt: now,
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: updated.campusId,
      payload: { schoolId, runId, entryId: updated.id },
    });

    const { bankAccountEncrypted: _b, mpesaPhoneEncrypted: _m, ...safe } = updated;
    return safe;
  }
}
