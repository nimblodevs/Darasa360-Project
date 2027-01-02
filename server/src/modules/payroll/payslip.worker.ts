import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import { PAYSLIP_TEMPLATE_VERSION, type PayslipPdfEngine } from './engines/payslip-pdf.engine.ts';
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

  public async processEntry(schoolId: string, entryId: string): Promise<boolean> {
    const entry = this.repo.findEntryById(schoolId, entryId);
    if (!entry) return false;
    if (entry.payslipStatus === 'REVOKED' || entry.disbursementStatus === 'BOUNCED') {
      return false;
    }
    const run = this.repo.findRunById(schoolId, entry.runId);
    if (!run || run.status !== 'PAID') return false;

    const school = this.repo.getDb().tables.schools.find((s) => s.id === schoolId);
    const schoolName = school?.name ?? 'Darasa360° School';
    const settings = this.repo.getSettings(schoolId, entry.organizationId);

    let signaturePng: Buffer | null = null;
    if (this.signatureResolver && run.approvedBy) {
      const sig = this.signatureResolver.findActiveForUser(schoolId, run.approvedBy);
      if (sig) {
        signaturePng = this.signatureResolver.resolveImmutablePng(schoolId, sig.id);
      }
    }

    try {
      const pdfBuffer = await this.pdf.renderPayslipPdf({
        schoolName,
        settings,
        run,
        entry,
        signaturePng,
      });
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
