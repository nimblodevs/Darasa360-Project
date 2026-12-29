import { TOKENS } from '../../common/constants/tokens.ts';

export const EXAMS_CONTRACT = TOKENS.EXAMS;

export * from './exams.types.ts';
export * from './exams.schema.ts';
export { ReportCardStorageService, REPORT_DOWNLOAD_TTL_SECONDS } from './report-card-storage.ts';
export {
  ReportCardPdfService,
  type MergedBundleResult,
  type RenderedReportCardPdf,
} from './report-card-pdf.service.ts';
export { ExamsRepository } from './exams.repository.ts';
export {
  BulkReportPdfWorker,
  BULK_RENDER_CONCURRENCY,
  BULK_REPORT_PDF_QUEUE,
} from './bulk-report-pdf.worker.ts';
export { ExamsService } from './exams.service.ts';
export { ExamsController, PublicExamsController } from './exams.controller.ts';
export { ExamsModule } from './exams.module.ts';
