import { generateUuid } from '../../core/crypto.ts';
import type { ReportCardRecord } from '../parent/index.ts';
import type { ExamsRepository } from './exams.repository.ts';
import type { ReportCardPdfService } from './report-card-pdf.service.ts';
import type { ReportCardStorageService } from './report-card-storage.ts';
import type { BulkReportPdfJobRecord } from './exams.types.ts';

export const BULK_REPORT_PDF_QUEUE = 'exams.bulk_merge_report_cards';
export const BULK_RENDER_CONCURRENCY = 3;

export interface BulkReportPdfJobItem {
  reportCard: ReportCardRecord;
  studentName: string;
  admissionNumber: string;
  gradeLevel: string;
  stream: string | null;
  campusName: string;
}

export interface BulkReportPdfEnqueueInput {
  organizationId: string;
  schoolId: string;
  schoolName: string;
  cycleId: string;
  cycleName: string;
  classSectionId: string;
  classSectionLabel: string;
  requestedByUserId: string;
  duplexSafe: boolean;
  includeZipArchive: boolean;
  items: BulkReportPdfJobItem[];
}

async function runInBatches<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function consume() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => consume());
  await Promise.all(runners);
  return results;
}

/**
 * Background worker for bulk class/stream report card PDF merging & archival ZIP.
 * Mirrors pg-boss queue semantics with async 202 acceptance and controlled
 * concurrency (= 3) so merging 50+ student streams stays bounded in memory.
 */
export class BulkReportPdfWorker {
  private readonly activePromises = new Map<string, Promise<BulkReportPdfJobRecord>>();

  constructor(
    private readonly repo: ExamsRepository,
    private readonly pdf: ReportCardPdfService,
    private readonly storage: ReportCardStorageService
  ) {}

  public enqueue(input: BulkReportPdfEnqueueInput): BulkReportPdfJobRecord {
    const now = new Date().toISOString();
    const job: BulkReportPdfJobRecord = {
      id: generateUuid(),
      queue: BULK_REPORT_PDF_QUEUE,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      cycleId: input.cycleId,
      cycleName: input.cycleName,
      classSectionId: input.classSectionId,
      classSectionLabel: input.classSectionLabel,
      requestedByUserId: input.requestedByUserId,
      status: 'queued',
      duplexSafe: input.duplexSafe,
      includeZipArchive: input.includeZipArchive,
      totalStudents: input.items.length,
      cachedCount: 0,
      renderedCount: 0,
      mergedPageCount: 0,
      blankPagesInserted: 0,
      bundleFileKey: null,
      zipFileKey: null,
      bundleSizeBytes: null,
      zipSizeBytes: null,
      errorMessage: null,
      createdAt: now,
      startedAt: null,
      completedAt: null,
    };
    this.repo.insertBulkJob(job);

    const promise = this.processJob(job.id, input).finally(() => {
      this.activePromises.delete(job.id);
    });
    this.activePromises.set(job.id, promise);

    // Prevent unhandled rejection crashes; status is persisted on the job record.
    promise.catch(() => undefined);

    return job;
  }

  public async waitForJob(jobId: string): Promise<void> {
    const pending = this.activePromises.get(jobId);
    if (pending) {
      await pending;
    }
  }

  private async processJob(
    jobId: string,
    input: BulkReportPdfEnqueueInput
  ): Promise<BulkReportPdfJobRecord> {
    this.repo.updateBulkJob(jobId, {
      status: 'active',
      startedAt: new Date().toISOString(),
    });

    try {
      // Yield one tick so the HTTP 202 response returns immediately
      await new Promise<void>((resolve) => setImmediate(resolve));

      const template = this.repo.getTemplate(input.schoolId);
      let cachedCount = 0;
      let renderedCount = 0;

      // Sort strictly alphabetically by student name, tie-breaking by admission number
      const ordered = [...input.items].sort(
        (a, b) =>
          a.studentName.localeCompare(b.studentName) ||
          a.admissionNumber.localeCompare(b.admissionNumber)
      );

      // Render or load cached individual PDFs with bounded concurrency (= 3)
      const renderedEntries = await runInBatches(
        ordered,
        BULK_RENDER_CONCURRENCY,
        async (item) => {
          const rc = item.reportCard;
          const fileKey =
            rc.pdfFileKey ||
            this.storage.buildIndividualPdfKey(input.schoolId, input.cycleId, rc.studentId);

          const isCacheValid =
            rc.templateVersionRendered === template.version &&
            Boolean(rc.pdfFileKey) &&
            this.storage.exists(rc.pdfFileKey);

          if (isCacheValid && rc.pdfFileKey) {
            const cachedBuffer = this.storage.readBuffer(rc.pdfFileKey);
            if (cachedBuffer) {
              cachedCount += 1;
              const safeAdm = item.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '');
              const safeName = item.studentName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
              return {
                buffer: cachedBuffer,
                filename: `${safeAdm}-${safeName}.pdf`,
              };
            }
          }

          const rendered = await this.pdf.renderReportCardPdf({
            schoolName: input.schoolName,
            campusName: item.campusName,
            studentName: item.studentName,
            admissionNumber: item.admissionNumber,
            gradeLevel: item.gradeLevel,
            stream: item.stream,
            examCycleName: input.cycleName,
            reportCard: rc,
            template,
          });
          this.storage.writeBuffer(fileKey, rendered.buffer);
          this.repo.updateReportCardPdfCache(rc, {
            verificationHash: rendered.verificationHash,
            pdfFileKey: fileKey,
            templateVersionRendered: template.version,
            pageCount: rendered.pageCount,
          });
          renderedCount += 1;

          const safeAdm = item.admissionNumber.replace(/[^a-zA-Z0-9_-]/g, '');
          const safeName = item.studentName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
          return {
            buffer: rendered.buffer,
            filename: `${safeAdm}-${safeName}.pdf`,
          };
        }
      );

      // Merge PDFs in exact alphabetical order with duplex-safe page breaks
      const merged = await this.pdf.mergeReportCardBundlePdf(
        renderedEntries.map((e) => e.buffer),
        { duplexSafe: input.duplexSafe }
      );
      const bundleFileKey = this.storage.buildBundlePdfKey(
        input.schoolId,
        input.cycleId,
        input.classSectionId
      );
      const bundleSizeBytes = this.storage.writeBuffer(bundleFileKey, merged.buffer);

      // Optional archival ZIP containing every individual student PDF
      let zipFileKey: string | null = null;
      let zipSizeBytes: number | null = null;
      if (input.includeZipArchive) {
        const zipBuffer = this.pdf.buildArchivalZipBuffer(
          renderedEntries.map((e) => ({ filename: e.filename, data: e.buffer }))
        );
        zipFileKey = this.storage.buildBundleZipKey(
          input.schoolId,
          input.cycleId,
          input.classSectionId
        );
        zipSizeBytes = this.storage.writeBuffer(zipFileKey, zipBuffer);
      }

      const completedAt = new Date().toISOString();
      const updated = this.repo.updateBulkJob(jobId, {
        status: 'completed',
        cachedCount,
        renderedCount,
        mergedPageCount: merged.totalPages,
        blankPagesInserted: merged.blankPagesInserted,
        bundleFileKey,
        zipFileKey,
        bundleSizeBytes,
        zipSizeBytes,
        completedAt,
      })!;

      // Notify requesting admin via notification log with signed download URL
      const signedBundle = this.storage.createSignedDownloadUrl(bundleFileKey);
      this.repo.getDb().insertParentNotificationLog({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        recipientUserId: input.requestedByUserId,
        notificationType: 'report_bundle_ready',
        channel: 'in_app',
        language: 'en',
        subject: `Report Card Print Bundle Ready: ${input.classSectionLabel}`,
        body: `Merged ${ordered.length} report cards (${merged.totalPages} pages${input.duplexSafe ? ', duplex-safe' : ''}) for ${input.cycleName}.`,
        status: 'sent',
        metadataJson: {
          jobId,
          cycleId: input.cycleId,
          classSectionId: input.classSectionId,
          downloadUrl: signedBundle.downloadUrl,
          expiresAt: signedBundle.expiresAt,
        },
        dedupeKey: `report-bundle:${jobId}`,
        createdAt: completedAt,
      });

      return updated;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Bulk report card bundle generation failed.';
      return (
        this.repo.updateBulkJob(jobId, {
          status: 'failed',
          errorMessage: message,
          completedAt: new Date().toISOString(),
        }) ?? this.repo.findBulkJob(input.schoolId, jobId)!
      );
    }
  }
}
