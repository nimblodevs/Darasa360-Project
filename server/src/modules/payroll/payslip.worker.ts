import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import {
  PAYSLIP_TEMPLATE_VERSION,
  type PayslipPdfEngine,
  type PayslipSchoolMeta,
  type PayslipYtdSummary,
} from './engines/payslip-pdf.engine.ts';
import { findKenyaBank } from './engines/export.engine.ts';
import type { PayslipTemplateKey } from './payroll.types.ts';
import type { PayrollRepository } from './payroll.repository.ts';
import type { PayrollStorageService } from './payroll-storage.ts';

export interface ActiveSignatureResolver {
  findActiveForUser: (schoolId: string, userId: string) => { id: string; sha256Hex: string } | null;
  resolveImmutablePng: (schoolId: string, signatureId: string) => Buffer | null;
}

/**
 * Bounded-concurrency (concurrency = 3) background worker that renders
 * tamper-evident A4 PDF payslips when payroll runs transition to PAID
 * or when bounced entries are REISSUED.
 */
export class PayslipWorker {
  private readonly concurrency = 3;
  private activeCount = 0;
  private readonly queue: Array<{ schoolId: string; entryId: string }> = [];
  private readonly pendingKeys = new Set<string>();

  constructor(
    private readonly repo: PayrollRepository,
    private readonly pdf: PayslipPdfEngine,
    private readonly storage: PayrollStorageService,
    private readonly events: DomainEventBus,
    private readonly signatureResolver?: ActiveSignatureResolver
  ) {}

  public register(): void {
    this.events.on('payroll.run_paid', async (event) => {
      const payload = event.payload as { schoolId?: string; runId?: string };
      if (!payload?.schoolId || !payload?.runId) return;
      const entries = this.repo.listEntriesByRun(payload.schoolId, payload.runId);
      for (const entry of entries) {
        if (entry.payslipStatus === 'QUEUED') {
          this.enqueue(payload.schoolId, entry.id);
        }
      }
    });

    this.events.on('payroll.entry_reissued', async (event) => {
      const payload = event.payload as { schoolId?: string; entryId?: string };
      if (!payload?.schoolId || !payload?.entryId) return;
      this.enqueue(payload.schoolId, payload.entryId);
    });
  }

  public enqueue(schoolId: string, entryId: string): void {
    const key = `${schoolId}:${entryId}`;
    if (this.pendingKeys.has(key)) return;
    this.pendingKeys.add(key);
    this.queue.push({ schoolId, entryId });
    this.drain();
  }

  private drain(): void {
    while (this.activeCount < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.activeCount += 1;
      void this.processEntry(job.schoolId, job.entryId).finally(() => {
        this.activeCount -= 1;
        this.pendingKeys.delete(`${job.schoolId}:${job.entryId}`);
        this.drain();
      });
    }
  }

  private computeYtd(schoolId: string, staffId: string, year: number, throughMonth: number): PayslipYtdSummary | null {
    const matchingRuns = this.repo
      .listRuns(schoolId)
      .filter((r) => r.status === 'PAID' && r.periodYear === year && r.periodMonth <= throughMonth);
    if (matchingRuns.length === 0) return null;
    const runMap = new Map(matchingRuns.map((r) => [r.id, r]));
    const monthsSet = new Set<number>();
    const ytd: PayslipYtdSummary = {
      year,
      throughMonth,
      monthsPaidCount: 0,
      grossPayCents: 0,
      taxableIncomeCents: 0,
      payeCents: 0,
      nssfCents: 0,
      shifCents: 0,
      ahlCents: 0,
      netPayCents: 0,
    };
    for (const e of this.repo.store.entries) {
      if (e.schoolId !== schoolId || e.staffId !== staffId) continue;
      const r = runMap.get(e.runId);
      if (!r || e.disbursementStatus === 'BOUNCED' || e.payslipStatus === 'REVOKED') continue;
      monthsSet.add(r.periodMonth);
      ytd.grossPayCents += e.grossPayCents;
      ytd.taxableIncomeCents += e.taxableIncomeCents;
      ytd.payeCents += e.netPayeCents;
      ytd.nssfCents += e.nssfTotalEmployeeCents;
      ytd.shifCents += e.shifEmployeeCents;
      ytd.ahlCents += e.housingLevyEmployeeCents;
      ytd.netPayCents += e.netPayCents;
    }
    ytd.monthsPaidCount = monthsSet.size;
    return ytd.monthsPaidCount > 0 ? ytd : null;
  }

  public async renderEntryBuffer(
    schoolId: string,
    entryId: string,
    templateOverride?: PayslipTemplateKey
  ): Promise<Buffer | null> {
    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry) return null;
    const run = this.repo.findRunById(schoolId, entry.runId);
    if (!run) return null;

    const school = this.repo.getDb().tables.schools.find((s) => s.id === schoolId);
    const schoolName = school?.name ?? 'Darasa360° School';
    const settings = this.repo.getSettings(schoolId, entry.organizationId);
    const schoolMeta: PayslipSchoolMeta = {
      email: school?.email ?? null,
      phoneNumber: school?.phoneNumber ?? null,
      county: school?.county ?? null,
      poAddress: school?.poAddress ?? null,
      logoDataUrl: school?.logoUrl ?? null,
    };
    const bankName = entry.bankCode ? findKenyaBank(entry.bankCode)?.shortName ?? null : null;
    const ytd = this.computeYtd(schoolId, entry.staffId, run.periodYear, run.periodMonth);

    let signaturePng: Buffer | null = null;
    if (this.signatureResolver && run.approvedBy) {
      const sig = this.signatureResolver.findActiveForUser(schoolId, run.approvedBy);
      if (sig) {
        signaturePng = this.signatureResolver.resolveImmutablePng(schoolId, sig.id);
      }
    }

    return this.pdf.renderPayslipPdf({
      schoolName,
      settings,
      run,
      entry,
      signaturePng,
      bankName,
      schoolMeta,
      ytd,
      template: templateOverride ?? settings.payslipTemplate ?? 'EXECUTIVE_GRID',
    });
  }

  public async processEntry(schoolId: string, entryId: string): Promise<boolean> {
    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry) return false;
    if (entry.payslipStatus === 'REVOKED' || entry.disbursementStatus === 'BOUNCED') {
      return false;
    }
    const run = this.repo.findRunById(schoolId, entry.runId);
    if (!run || run.status !== 'PAID') return false;

    const settings = this.repo.getSettings(schoolId, entry.organizationId);
    const templateKey: PayslipTemplateKey = settings.payslipTemplate ?? 'EXECUTIVE_GRID';

    try {
      const pdfBuffer = await this.renderEntryBuffer(schoolId, entryId, templateKey);
      if (!pdfBuffer) return false;
      const storageKey = this.storage.buildPayslipKey(
        schoolId,
        run.periodYear,
        run.periodMonth,
        entry.staffId
      );
      this.storage.writePdfAtomic(storageKey, pdfBuffer);
      this.repo.updateEntry(schoolId, entry.id, {
        payslipStatus: 'GENERATED',
        payslipStorageKey: storageKey,
        payslipGeneratedAt: new Date().toISOString(),
        payslipTemplateVersion: PAYSLIP_TEMPLATE_VERSION,
        payslipTemplateKey: templateKey,
        payslipError: null,
      });
      return true;
    } catch (err) {
      this.repo.updateEntry(schoolId, entry.id, {
        payslipStatus: 'FAILED',
        payslipError: err instanceof Error ? err.message.slice(0, 240) : 'PDF rendering failed.',
      });
      return false;
    }
  }
}
