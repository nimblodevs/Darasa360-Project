import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DynamicModule, Global, Module } from '@nestjs/common';
import { TOKENS } from '../common/constants/tokens.ts';
import {
  AUTH_CONTEXT_RESOLVER,
  type AuthContextResolver,
} from '../common/types/authz-context.ts';
import { ConfigService } from '../config/config.service.ts';
import { DomainEventBus } from '../events/domain-event-bus.ts';
import { AcademicsService, ACADEMICS_CONTRACT } from '../modules/academics/index.ts';
import {
  AssignmentAuditService,
  AssignmentExportService,
  AssignmentRosterSyncListener,
  AssignmentsAnalyticsService,
  AssignmentScheduler,
  AssignmentSettingsService,
  AssignmentsService,
  AssignmentWorkerDispatcher,
  ASSIGNMENTS_CONTRACT,
  SubmissionsService,
} from '../modules/assignments/index.ts';
import { AuditService, AUDIT_CONTRACT } from '../modules/audit/index.ts';
import { AuthService, AUTH_CONTRACT } from '../modules/auth/index.ts';
import { AuthzService, AUTHZ_CONTRACT } from '../modules/authz/index.ts';
import { IdentityService, IDENTITY_CONTRACT } from '../modules/identity/index.ts';
import { MembershipService, MEMBERSHIPS_CONTRACT } from '../modules/memberships/index.ts';
import { RbacService, RBAC_CONTRACT } from '../modules/rbac/index.ts';
import { ComplianceAlertsWorker, StaffService, STAFF_CONTRACT } from '../modules/staff/index.ts';
import { StudentsService, STUDENTS_CONTRACT } from '../modules/students/index.ts';
import { AdmissionsService, ADMISSIONS_CONTRACT } from '../modules/admissions/index.ts';
import { OrganizationsService, ORGANIZATIONS_CONTRACT } from '../modules/organizations/index.ts';
import { BillingService, BILLING_CONTRACT } from '../modules/billing/index.ts';
import {
  FinanceAdjustmentsService,
  FinanceChannelsService,
  FinanceExportService,
  FinanceInvoicingService,
  FinancePdfService,
  FinanceReconciliationService,
  FinanceReminderWorker,
  FinanceReportingService,
  FinanceRepository,
  FINANCE_CONTRACT,
} from '../modules/finance/index.ts';
import {
  ParentPdfService,
  ParentRepository,
  ParentService,
  ParentWorkerService,
  PARENT_CONTRACT,
} from '../modules/parent/index.ts';
import {
  AttendanceAlertsWorker,
  AttendanceRepository,
  AttendanceService,
  ATTENDANCE_CONTRACT,
} from '../modules/attendance/index.ts';
import {
  BulkReportPdfWorker,
  ExamsRepository,
  ExamsService,
  EXAMS_CONTRACT,
  ReportCardPdfService,
  ReportCardStorageService,
} from '../modules/exams/index.ts';
import { MailService, MAIL_CONTRACT } from '../modules/mail/index.ts';
import {
  SIGNATURES_CONTRACT,
  SignaturesRepository,
  SignaturesService,
  SignatureStorageService,
} from '../modules/signatures/index.ts';
import {
  LEDGER_CONTRACT,
  LedgerRepository,
  LedgerService,
} from '../modules/ledger/index.ts';
import {
  KraP9Service,
  PAYROLL_CONTRACT,
  PayrollDisbursementService,
  PayrollReconciliationService,
  PayrollRepository,
  PayrollService,
  PayrollStorageService,
  PayslipPdfEngine,
  PayslipWorker,
} from '../modules/payroll/index.ts';
import { DarasaDatabase } from './db.ts';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import {
  seedDemoApplicantsIfEmpty,
  seedDemoDataIfEmpty,
  seedV2PlacementsAndBillingIfEmpty,
} from './seed.ts';
import { seedExpandedModuleData } from './seedExpanded.ts';
import { seedFinanceDataIfEmpty } from './seedFinance.ts';
import { seedParentDataIfEmpty } from './seedParent.ts';
import { seedAttendanceDataIfEmpty } from './seedAttendance.ts';
import { seedExamsDataIfEmpty } from './seedExams.ts';
import { seedLedgerAndPayrollIfEmpty } from './seedLedgerAndPayroll.ts';
import { seedCompleteSampleData } from './seedCompleteSampleData.ts';
import {
  TRANSPORT_CONTRACT,
  TransportRepository,
  TransportService,
} from '../modules/transport/index.ts';
import {
  VISITORS_CONTRACT,
  VisitorsRepository,
  VisitorsService,
} from '../modules/visitors/index.ts';
import {
  LIBRARY_CONTRACT,
  LibraryRepository,
  LibraryService,
} from '../modules/library/index.ts';
import { seedOperationsDataIfEmpty } from './seedOperations.ts';
import {
  INVENTORY_CONTRACT,
  InventoryRepository,
  InventoryService,
} from '../modules/inventory/index.ts';
import {
  PROCUREMENT_CONTRACT,
  ProcurementRepository,
  ProcurementService,
} from '../modules/procurement/index.ts';
import { seedSupplyChainDataIfEmpty } from './seedSupplyChain.ts';
import { generateUuid } from './crypto.ts';
import { PostgresClient } from '../database/postgres.client.ts';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface DarasaRuntime {
  config: ConfigService;
  db: DarasaDatabase;
  postgres: PostgresClient | null;
  events: DomainEventBus;
  audit: AuditService;
  rbac: RbacService;
  identity: IdentityService;
  organizations: OrganizationsService;
  memberships: MembershipService;
  authz: AuthzService;
  auth: AuthService;
  students: StudentsService;
  admissions: AdmissionsService;
  academics: AcademicsService;
  assignments: AssignmentsService;
  assignmentSubmissions: SubmissionsService;
  assignmentSettings: AssignmentSettingsService;
  assignmentAnalytics: AssignmentsAnalyticsService;
  assignmentAudit: AssignmentAuditService;
  assignmentExports: AssignmentExportService;
  assignmentWorkers: AssignmentWorkerDispatcher;
  assignmentScheduler: AssignmentScheduler;
  billing: BillingService;
  financeRepository: FinanceRepository;
  financeChannels: FinanceChannelsService;
  financeInvoicing: FinanceInvoicingService;
  financeReconciliation: FinanceReconciliationService;
  financeAdjustments: FinanceAdjustmentsService;
  financePdf: FinancePdfService;
  financeReporting: FinanceReportingService;
  financeExports: FinanceExportService;
  financeReminders: FinanceReminderWorker;
  parentRepository: ParentRepository;
  parentPdf: ParentPdfService;
  parentWorker: ParentWorkerService;
  parent: ParentService;
  examsRepository: ExamsRepository;
  examsPdf: ReportCardPdfService;
  examsWorker: BulkReportPdfWorker;
  exams: ExamsService;
  examsVerifyLimiter: SlidingWindowRateLimiter;
  attendanceRepository: AttendanceRepository;
  attendanceWorker: AttendanceAlertsWorker;
  attendance: AttendanceService;
  staff: StaffService;
  staffComplianceWorker: ComplianceAlertsWorker;
  mail: MailService;
  signaturesRepository: SignaturesRepository;
  signaturesStorage: SignatureStorageService;
  signatures: SignaturesService;
  ledgerRepository: LedgerRepository;
  ledger: LedgerService;
  payrollRepository: PayrollRepository;
  payrollStorage: PayrollStorageService;
  payrollPdf: PayslipPdfEngine;
  payrollWorker: PayslipWorker;
  payroll: PayrollService;
  payrollDisbursement: PayrollDisbursementService;
  payrollReconciliation: PayrollReconciliationService;
  payrollP9: KraP9Service;
  payrollVerifyLimiter: SlidingWindowRateLimiter;
  transportRepository: TransportRepository;
  transport: TransportService;
  visitorsRepository: VisitorsRepository;
  visitors: VisitorsService;
  libraryRepository: LibraryRepository;
  library: LibraryService;
  inventoryRepository: InventoryRepository;
  inventory: InventoryService;
  procurementRepository: ProcurementRepository;
  procurement: ProcurementService;
  procurementVerifyLimiter: SlidingWindowRateLimiter;
  authIpLimiter: SlidingWindowRateLimiter;
  loginAccountLimiter: SlidingWindowRateLimiter;
  authContextResolver: AuthContextResolver;
}

export function createDarasaRuntime(): DarasaRuntime {
  const config = new ConfigService();
  const cfg = config.get();
  const persistPath = path.resolve(serverRoot, cfg.dataDir, 'darasa360-store.json');

  const db = new DarasaDatabase({ persistPath });
  if (cfg.nodeEnv !== 'production') {
    seedDemoDataIfEmpty(db);
    seedDemoApplicantsIfEmpty(db);
    seedV2PlacementsAndBillingIfEmpty(db);
    seedExpandedModuleData(db);
  }
  const postgres = cfg.databaseUrl ? new PostgresClient(cfg.databaseUrl) : null;
  const events = new DomainEventBus();
  const audit = new AuditService(db);
  const rbac = new RbacService(db, audit);
  const identity = new IdentityService(db);
  const organizations = new OrganizationsService(db, audit, events);
  const memberships = new MembershipService(db, organizations, rbac, identity, audit, events);
  const authz = new AuthzService(identity, memberships, rbac, organizations, config);
  const mail = new MailService(config);
  const auth = new AuthService(db, config, identity, organizations, memberships, audit, events, mail);
  const students = new StudentsService(db, organizations, audit, events);
  const admissions = new AdmissionsService(db, organizations, audit, events);
  const academics = new AcademicsService(db, organizations, audit, events);
  const assignmentSettings = new AssignmentSettingsService(db);
  const assignmentAudit = new AssignmentAuditService(db);
  const assignmentWorkers = new AssignmentWorkerDispatcher(db, assignmentSettings);
  const assignmentScheduler = new AssignmentScheduler(assignmentWorkers);
  const assignmentAnalytics = new AssignmentsAnalyticsService(db, assignmentSettings);
  const assignmentExports = new AssignmentExportService(db);
  const assignments = new AssignmentsService(db, audit, {
    settingsService: assignmentSettings,
    auditService: assignmentAudit,
    dispatcher: assignmentWorkers,
    analyticsService: assignmentAnalytics,
  });
  const assignmentSubmissions = new SubmissionsService(
    db,
    assignmentSettings,
    assignmentAudit,
    assignmentWorkers
  );
  const assignmentRosterSync = new AssignmentRosterSyncListener(db, events);
  assignmentRosterSync.register();
  if (cfg.nodeEnv !== 'test') {
    assignmentScheduler.start();
  }
  const billing = new BillingService(db, organizations, academics, audit, events);
  billing.registerEventHandlers();
  const signaturesRepository = new SignaturesRepository(db);
  const signaturesStorage = new SignatureStorageService(config, serverRoot);
  const signatures = new SignaturesService(signaturesRepository, signaturesStorage, audit);
  const ledgerRepository = new LedgerRepository(db);
  const ledger = new LedgerService(ledgerRepository, audit, events);
  const postLedgerJournal = (input: Parameters<LedgerService['postSystemJournal']>[0]) =>
    ledger.postSystemJournal(input);
  const financeRepository = new FinanceRepository(db);
  const financeChannels = new FinanceChannelsService(financeRepository, config);
  const financeInvoicing = new FinanceInvoicingService(financeRepository, postLedgerJournal);
  const financeReconciliation = new FinanceReconciliationService(
    financeRepository,
    financeChannels,
    (schoolId, userId) => signatures.findActiveSignatureForUser(schoolId, userId),
    postLedgerJournal
  );
  const financeAdjustments = new FinanceAdjustmentsService(financeRepository, postLedgerJournal);
  const financePdf = new FinancePdfService(financeRepository, config);
  const financeReporting = new FinanceReportingService(financeRepository);
  const financeExports = new FinanceExportService(financeRepository);
  const financeReminders = new FinanceReminderWorker(financeRepository);
  if (cfg.nodeEnv !== 'production') {
    seedFinanceDataIfEmpty({
      db,
      repo: financeRepository,
      channels: financeChannels,
      invoicing: financeInvoicing,
      reconciliation: financeReconciliation,
      adjustments: financeAdjustments,
    });
    seedParentDataIfEmpty({
      db,
      encryptionKey: cfg.twoFactorEncryptionKey,
    });
    seedAttendanceDataIfEmpty(db);
  }
  const parentRepository = new ParentRepository(db);
  const parentPdf = new ParentPdfService(config);
  const parentWorker = new ParentWorkerService(parentRepository);
  if (cfg.nodeEnv !== 'test') {
    parentWorker.startWeeklyScheduler();
  }
  const parent = new ParentService(
    parentRepository,
    config,
    audit,
    events,
    parentWorker,
    parentPdf,
    financeInvoicing
  );
  const examsRepository = new ExamsRepository(db);
  const examsPdf = new ReportCardPdfService(config);
  const examsStorage = new ReportCardStorageService(config, serverRoot);
  const examsWorker = new BulkReportPdfWorker(examsRepository, examsPdf, examsStorage);
  const exams = new ExamsService(
    examsRepository,
    examsPdf,
    examsStorage,
    examsWorker,
    financeRepository,
    financeInvoicing,
    audit,
    {
      findActiveForUser: (schoolId, userId) => signatures.findActiveSignatureForUser(schoolId, userId),
      resolveImmutablePng: (schoolId, signatureId) => signatures.resolveImmutableSignaturePng(schoolId, signatureId),
    }
  );
  if (cfg.nodeEnv !== 'production') {
    seedExamsDataIfEmpty({
      db,
      examsRepo: examsRepository,
      examsPdf,
      financeInvoicing,
    });
  }
  const examsVerifyLimiter = new SlidingWindowRateLimiter(60_000, 30);
  const attendanceRepository = new AttendanceRepository(db);
  const attendanceWorker = new AttendanceAlertsWorker(attendanceRepository);
  if (cfg.nodeEnv !== 'test') {
    attendanceWorker.startScheduler();
  }
  const attendance = new AttendanceService(attendanceRepository, attendanceWorker, audit);
  const staff = new StaffService(db, organizations, audit, events);
  const staffComplianceWorker = new ComplianceAlertsWorker(db);
  if (cfg.nodeEnv !== 'test') {
    staffComplianceWorker.startScheduler();
  }

  const payrollRepository = new PayrollRepository(db, cfg.twoFactorEncryptionKey);
  const payrollStorage = new PayrollStorageService(config, serverRoot);
  const payrollPdf = new PayslipPdfEngine(config);
  const payrollWorker = new PayslipWorker(
    payrollRepository,
    payrollPdf,
    payrollStorage,
    events,
    {
      findActiveForUser: (schoolId, userId) => signatures.findActiveSignatureForUser(schoolId, userId),
      resolveImmutablePng: (schoolId, signatureId) =>
        signatures.resolveImmutableSignaturePng(schoolId, signatureId)?.buffer ?? null,
    }
  );
  payrollWorker.register();
  const payroll = new PayrollService(
    payrollRepository,
    payrollStorage,
    audit,
    events,
    postLedgerJournal,
    {
      getPayrollUnpaidLeaveInputs: (schoolId, year, month) =>
        staff.leaveManager.getPayrollUnpaidLeaveInputs(schoolId, year, month),
      getPayrollExitSettlementInputs: (schoolId, year, month) =>
        staff.lifecycle.getPayrollExitSettlementInputs(schoolId, year, month),
      lockLeaveRequestsInPayrollRun: (schoolId, leaveIds, runId) =>
        staff.leaveManager.lockLeaveRequestsInPayrollRun(schoolId, leaveIds, runId),
      releaseLeaveRequestsForVoidedRun: (schoolId, runId) =>
        staff.leaveManager.releaseLeaveRequestsForVoidedRun(schoolId, runId),
      markExitCasesSettledInPayroll: (schoolId, staffIds, runId, actorUserId) =>
        staff.lifecycle.markExitCasesSettledInPayroll(schoolId, staffIds, runId, actorUserId),
      releaseExitCasesForVoidedRun: (schoolId, runId) =>
        staff.lifecycle.releaseExitCasesForVoidedRun(schoolId, runId),
    }
  );
  const payrollDisbursement = new PayrollDisbursementService(
    payrollRepository,
    payrollStorage,
    audit,
    events,
    postLedgerJournal
  );
  const payrollReconciliation = new PayrollReconciliationService(
    payrollRepository,
    audit,
    events,
    postLedgerJournal,
    (schoolId, accountCode) => ledger.getAccountNetBalanceCents(schoolId, accountCode)
  );
  const payrollP9 = new KraP9Service(payrollRepository, payrollPdf);
  const payrollVerifyLimiter = new SlidingWindowRateLimiter(60_000, 30);

  if (cfg.nodeEnv !== 'production') {
    void seedLedgerAndPayrollIfEmpty({
      db,
      encryptionKey: cfg.twoFactorEncryptionKey,
      ledgerRepo: ledgerRepository,
      ledger,
      payrollRepo: payrollRepository,
      payrollStorage,
      payrollPdf,
    }).finally(() => {
      try {
        seedCompleteSampleData({
          db,
          encryptionKey: cfg.twoFactorEncryptionKey,
          complianceWorker: staffComplianceWorker,
          payrollStorage,
          payrollPdf,
        });
      } catch (err) {
        console.warn('[seed] seedCompleteSampleData warning:', err);
      }
    });
  }

  const transportRepository = new TransportRepository(db);
  const transport = new TransportService(transportRepository, audit, events);
  const visitorsRepository = new VisitorsRepository(db);
  const visitors = new VisitorsService(visitorsRepository, audit, events);
  const libraryRepository = new LibraryRepository(db);
  const library = new LibraryService(libraryRepository, audit, events);
  library.registerEventListeners();

  // Cross-module finance invoice listeners for Transport subscriptions and Library fines
  events.on('transport.subscription_activated', (event) => {
    if (!event.schoolId) return;
    const studentId = String(event.payload?.studentId ?? '');
    const feeCents = Number(event.payload?.feeCents ?? 0);
    const routeName = String(event.payload?.routeName ?? 'School Transport');
    const subscriptionId = String(event.payload?.subscriptionId ?? '');
    const voteheadCode = String(event.payload?.voteheadCode ?? 'TRANSPORT');
    if (!studentId || feeCents <= 0) return;

    const openInvoices = financeRepository.listOpenInvoicesForStudent(event.schoolId, studentId);
    const target = openInvoices[0];
    if (!target) return;
    const amountKes = Math.round(feeCents) / 100;
    const votehead = financeRepository.findVoteheadByCode(event.schoolId, voteheadCode);
    financeRepository.store.studentInvoiceItems.push({
      id: generateUuid(),
      schoolId: event.schoolId,
      invoiceId: target.id,
      voteheadId: votehead?.id ?? null,
      description: `Transport — ${routeName}`,
      amount: amountKes,
      amountPaid: 0,
      isCarryForward: false,
    });
    financeRepository.updateInvoice(event.schoolId, target.id, {
      subtotalAmount: Math.round((target.subtotalAmount + amountKes) * 100) / 100,
      totalAmount: Math.round((target.totalAmount + amountKes) * 100) / 100,
    });
    if (subscriptionId) {
      const sub = transportRepository.store.subscriptions.find((s) => s.id === subscriptionId);
      if (sub) {
        sub.financeBilledInvoiceId = target.id;
        transportRepository.persist();
      }
    }
  });

  events.on('library.fine_assessed', (event) => {
    if (!event.schoolId) return;
    const studentId = String(event.payload?.studentId ?? '');
    const amountCents = Number(event.payload?.amountCents ?? 0);
    const reason = String(event.payload?.reason ?? 'Library Fine');
    if (!studentId || amountCents <= 0) return;

    const openInvoices = financeRepository.listOpenInvoicesForStudent(event.schoolId, studentId);
    const target = openInvoices[0];
    if (!target) return;
    const amountKes = Math.round(amountCents) / 100;
    financeRepository.store.studentInvoiceItems.push({
      id: generateUuid(),
      schoolId: event.schoolId,
      invoiceId: target.id,
      voteheadId: null,
      description: reason,
      amount: amountKes,
      amountPaid: 0,
      isCarryForward: false,
    });
    financeRepository.updateInvoice(event.schoolId, target.id, {
      subtotalAmount: Math.round((target.subtotalAmount + amountKes) * 100) / 100,
      totalAmount: Math.round((target.totalAmount + amountKes) * 100) / 100,
    });
  });

  if (cfg.nodeEnv !== 'production') {
    try {
      seedOperationsDataIfEmpty(db);
    } catch (err) {
      console.warn('[seed] seedOperationsDataIfEmpty warning:', err);
    }
  }

  const inventoryRepository = new InventoryRepository(db);
  const inventory = new InventoryService(inventoryRepository, audit, events);
  inventory.registerEventListeners();

  const procurementRepository = new ProcurementRepository(db);
  const procurement = new ProcurementService(procurementRepository, audit, events);
  const procurementVerifyLimiter = new SlidingWindowRateLimiter(60_000, 30);

  // Double-entry General Ledger hooks for Inventory & Procurement
  events.on('inventory.department_issued', (event) => {
    if (!event.schoolId || !event.organizationId) return;
    const amountCents = Math.round(Number(event.payload?.amountCents ?? 0));
    if (amountCents <= 0) return;
    const expenseAccount = String(event.payload?.glExpenseAccountCode ?? '5310');
    const assetAccount = String(event.payload?.glAssetAccountCode ?? '1310');
    const movementId = String(event.payload?.movementId ?? generateUuid());
    const itemName = String(event.payload?.itemName ?? 'Stock item');
    const dept = String(event.payload?.departmentCode ?? 'GENERAL');
    ledger.postSystemJournal({
      organizationId: event.organizationId,
      schoolId: event.schoolId,
      campusId: event.campusId,
      entryDate: event.occurredAt.slice(0, 10),
      sourceType: 'INVENTORY_ISSUE',
      sourceId: movementId,
      idempotencyKey: `inv-issue:${movementId}`,
      reference: dept,
      description: `Store issue to ${dept}: ${itemName}`,
      actorUserId: event.actorUserId ?? 'system',
      lines: [
        { accountCode: expenseAccount, debitCents: amountCents, creditCents: 0, description: `${itemName} issued to ${dept}` },
        { accountCode: assetAccount, debitCents: 0, creditCents: amountCents, description: `Stores inventory reduction (${itemName})` },
      ],
    });
  });

  events.on('inventory.stocktake_adjusted', (event) => {
    if (!event.schoolId || !event.organizationId) return;
    const varianceValueCents = Math.round(Number(event.payload?.varianceValueCents ?? 0));
    if (varianceValueCents === 0) return;
    const absAmount = Math.abs(varianceValueCents);
    const refId = String(event.payload?.referenceId ?? generateUuid());
    const description = String(event.payload?.description ?? 'Stocktake variance adjustment');
    const isShrinkage = varianceValueCents < 0;
    ledger.postSystemJournal({
      organizationId: event.organizationId,
      schoolId: event.schoolId,
      campusId: event.campusId,
      entryDate: event.occurredAt.slice(0, 10),
      sourceType: 'INVENTORY_ADJUSTMENT',
      sourceId: refId,
      idempotencyKey: `inv-adj:${refId}`,
      reference: refId.slice(0, 12),
      description,
      actorUserId: event.actorUserId ?? 'system',
      lines: isShrinkage
        ? [
            { accountCode: '5390', debitCents: absAmount, creditCents: 0, description: 'Inventory shrinkage / write-off' },
            { accountCode: '1310', debitCents: 0, creditCents: absAmount, description: 'Stores inventory reduction' },
          ]
        : [
            { accountCode: '1310', debitCents: absAmount, creditCents: 0, description: 'Inventory surplus adjustment' },
            { accountCode: '5390', debitCents: 0, creditCents: absAmount, description: 'Stocktake variance gain' },
          ],
    });
  });

  events.on('procurement.invoice_matched', (event) => {
    if (!event.schoolId || !event.organizationId) return;
    const invoiceId = String(event.payload?.invoiceId ?? '');
    const grossTotalCents = Math.round(Number(event.payload?.grossTotalCents ?? 0));
    const whtCents = Math.round(Number(event.payload?.withholdingTaxCents ?? 0));
    const netPayableCents = Math.round(Number(event.payload?.netPayableCents ?? 0));
    if (!invoiceId || grossTotalCents <= 0) return;
    const isStock = Boolean(event.payload?.isStockInvoice);
    const debitAccount = isStock ? '1310' : String(event.payload?.expenseAccountCode ?? '5410');
    const vendorName = String(event.payload?.vendorName ?? 'Vendor');
    const etimsInv = String(event.payload?.etimsInvoiceNumber ?? invoiceId);
    const lines: Array<{ accountCode: string; debitCents: number; creditCents: number; description: string }> = [
      { accountCode: debitAccount, debitCents: grossTotalCents, creditCents: 0, description: `Matched eTIMS invoice ${etimsInv} — ${vendorName}` },
      { accountCode: '2210', debitCents: 0, creditCents: netPayableCents, description: `Trade creditor payable (${vendorName})` },
    ];
    if (whtCents > 0) {
      lines.push({ accountCode: '2220', debitCents: 0, creditCents: whtCents, description: `KRA Withholding Tax (${etimsInv})` });
    }
    ledger.postSystemJournal({
      organizationId: event.organizationId,
      schoolId: event.schoolId,
      campusId: event.campusId,
      entryDate: event.occurredAt.slice(0, 10),
      sourceType: 'PROCUREMENT_INVOICE',
      sourceId: invoiceId,
      idempotencyKey: `proc-inv:${invoiceId}`,
      reference: etimsInv,
      description: `Supplier invoice accrual — ${vendorName} (${etimsInv})`,
      actorUserId: event.actorUserId ?? 'system',
      lines,
    });
  });

  events.on('procurement.vendor_paid', (event) => {
    if (!event.schoolId || !event.organizationId) return;
    const invoiceId = String(event.payload?.invoiceId ?? '');
    const netPayableCents = Math.round(Number(event.payload?.netPayableCents ?? 0));
    if (!invoiceId || netPayableCents <= 0) return;
    const vendorName = String(event.payload?.vendorName ?? 'Vendor');
    const paymentRef = String(event.payload?.paymentReference ?? invoiceId);
    const method = String(event.payload?.paymentMethod ?? 'EFT');
    ledger.postSystemJournal({
      organizationId: event.organizationId,
      schoolId: event.schoolId,
      campusId: event.campusId,
      entryDate: event.occurredAt.slice(0, 10),
      sourceType: 'PROCUREMENT_PAYMENT',
      sourceId: invoiceId,
      idempotencyKey: `proc-pay:${invoiceId}`,
      reference: paymentRef,
      description: `${method} payout to ${vendorName} (${paymentRef})`,
      actorUserId: event.actorUserId ?? 'system',
      lines: [
        { accountCode: '2210', debitCents: netPayableCents, creditCents: 0, description: `Settle payable — ${vendorName}` },
        { accountCode: '1110', debitCents: 0, creditCents: netPayableCents, description: `${method} payment ${paymentRef}` },
      ],
    });
  });

  if (cfg.nodeEnv !== 'production') {
    try {
      seedSupplyChainDataIfEmpty(db);
    } catch (err) {
      console.warn('[seed] seedSupplyChainDataIfEmpty warning:', err);
    }
  }

  const authIpLimiter = new SlidingWindowRateLimiter(60_000, 30);
  const loginAccountLimiter = new SlidingWindowRateLimiter(60_000, 12);

  const authContextResolver: AuthContextResolver = {
    resolveFromBearerToken(input) {
      const verified = auth.verifyAccessToken(input.token);
      return authz.resolveContext({
        userId: verified.userId,
        sessionId: verified.sessionId,
        requestedOrganizationId: input.requestedOrganizationId,
        requestedSchoolId: input.requestedSchoolId,
        requestedCampusId: input.requestedCampusId,
        requestedRoleKey: input.requestedRoleKey ?? null,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    },
  };

  return {
    config,
    db,
    postgres,
    events,
    audit,
    rbac,
    identity,
    organizations,
    memberships,
    authz,
    auth,
    students,
    admissions,
    academics,
    assignments,
    assignmentSubmissions,
    assignmentSettings,
    assignmentAnalytics,
    assignmentAudit,
    assignmentExports,
    assignmentWorkers,
    assignmentScheduler,
    billing,
    financeRepository,
    financeChannels,
    financeInvoicing,
    financeReconciliation,
    financeAdjustments,
    financePdf,
    financeReporting,
    financeExports,
    financeReminders,
    parentRepository,
    parentPdf,
    parentWorker,
    parent: parent,
    examsRepository,
    examsPdf,
    examsWorker,
    exams,
    examsVerifyLimiter,
    attendanceRepository,
    attendanceWorker,
    attendance,
    staff,
    staffComplianceWorker,
    mail,
    signaturesRepository,
    signaturesStorage,
    signatures,
    ledgerRepository,
    ledger,
    payrollRepository,
    payrollStorage,
    payrollPdf,
    payrollWorker,
    payroll,
    payrollDisbursement,
    payrollReconciliation,
    payrollP9,
    payrollVerifyLimiter,
    transportRepository,
    transport,
    visitorsRepository,
    visitors,
    libraryRepository,
    library,
    inventoryRepository,
    inventory,
    procurementRepository,
    procurement,
    procurementVerifyLimiter,
    authIpLimiter,
    loginAccountLimiter,
    authContextResolver,
  };
}

@Global()
@Module({})
export class CoreModule {
  static register(runtime: DarasaRuntime): DynamicModule {
    const providers = [
      { provide: TOKENS.CONFIG, useValue: runtime.config },
      { provide: TOKENS.DB, useValue: runtime.db },
      { provide: TOKENS.EVENTS, useValue: runtime.events },
      { provide: TOKENS.AUDIT, useValue: runtime.audit },
      { provide: TOKENS.RBAC, useValue: runtime.rbac },
      { provide: TOKENS.IDENTITY, useValue: runtime.identity },
      { provide: TOKENS.ORGANIZATIONS, useValue: runtime.organizations },
      { provide: TOKENS.MEMBERSHIPS, useValue: runtime.memberships },
      { provide: TOKENS.AUTHZ, useValue: runtime.authz },
      { provide: TOKENS.AUTH, useValue: runtime.auth },
      { provide: TOKENS.STUDENTS, useValue: runtime.students },
      { provide: TOKENS.ADMISSIONS, useValue: runtime.admissions },
      { provide: TOKENS.ACADEMICS, useValue: runtime.academics },
      { provide: TOKENS.ASSIGNMENTS, useValue: runtime.assignments },
      { provide: TOKENS.ASSIGNMENT_SUBMISSIONS, useValue: runtime.assignmentSubmissions },
      { provide: TOKENS.ASSIGNMENT_SETTINGS, useValue: runtime.assignmentSettings },
      { provide: TOKENS.ASSIGNMENT_ANALYTICS, useValue: runtime.assignmentAnalytics },
      { provide: TOKENS.ASSIGNMENT_AUDIT, useValue: runtime.assignmentAudit },
      { provide: TOKENS.ASSIGNMENT_EXPORTS, useValue: runtime.assignmentExports },
      { provide: TOKENS.ASSIGNMENT_WORKERS, useValue: runtime.assignmentWorkers },
      { provide: TOKENS.BILLING, useValue: runtime.billing },
      { provide: TOKENS.FINANCE_REPOSITORY, useValue: runtime.financeRepository },
      { provide: TOKENS.FINANCE_CHANNELS, useValue: runtime.financeChannels },
      { provide: TOKENS.FINANCE_INVOICING, useValue: runtime.financeInvoicing },
      { provide: TOKENS.FINANCE_RECONCILIATION, useValue: runtime.financeReconciliation },
      { provide: TOKENS.FINANCE_ADJUSTMENTS, useValue: runtime.financeAdjustments },
      { provide: TOKENS.FINANCE_PDF, useValue: runtime.financePdf },
      { provide: TOKENS.FINANCE_REPORTING, useValue: runtime.financeReporting },
      { provide: TOKENS.FINANCE_EXPORTS, useValue: runtime.financeExports },
      { provide: TOKENS.FINANCE_REMINDERS, useValue: runtime.financeReminders },
      { provide: TOKENS.PARENT, useValue: runtime.parent },
      { provide: TOKENS.PARENT_WORKER, useValue: runtime.parentWorker },
      { provide: TOKENS.PARENT_PDF, useValue: runtime.parentPdf },
      { provide: TOKENS.EXAMS, useValue: runtime.exams },
      { provide: TOKENS.EXAMS_REPOSITORY, useValue: runtime.examsRepository },
      { provide: TOKENS.EXAMS_PDF, useValue: runtime.examsPdf },
      { provide: TOKENS.EXAMS_WORKER, useValue: runtime.examsWorker },
      { provide: TOKENS.EXAMS_VERIFY_LIMITER, useValue: runtime.examsVerifyLimiter },
      { provide: TOKENS.ATTENDANCE, useValue: runtime.attendance },
      { provide: TOKENS.ATTENDANCE_WORKER, useValue: runtime.attendanceWorker },
      { provide: TOKENS.STAFF, useValue: runtime.staff },
      { provide: TOKENS.STAFF_COMPLIANCE_WORKER, useValue: runtime.staffComplianceWorker },
      { provide: TOKENS.MAIL, useValue: runtime.mail },
      { provide: TOKENS.SIGNATURES, useValue: runtime.signatures },
      { provide: TOKENS.SIGNATURES_REPOSITORY, useValue: runtime.signaturesRepository },
      { provide: TOKENS.SIGNATURES_STORAGE, useValue: runtime.signaturesStorage },
      { provide: TOKENS.LEDGER_REPOSITORY, useValue: runtime.ledgerRepository },
      { provide: TOKENS.LEDGER, useValue: runtime.ledger },
      { provide: TOKENS.PAYROLL_REPOSITORY, useValue: runtime.payrollRepository },
      { provide: TOKENS.PAYROLL_STORAGE, useValue: runtime.payrollStorage },
      { provide: TOKENS.PAYROLL_PDF, useValue: runtime.payrollPdf },
      { provide: TOKENS.PAYROLL_WORKER, useValue: runtime.payrollWorker },
      { provide: TOKENS.PAYROLL, useValue: runtime.payroll },
      { provide: TOKENS.PAYROLL_DISBURSEMENT, useValue: runtime.payrollDisbursement },
      { provide: TOKENS.PAYROLL_RECONCILIATION, useValue: runtime.payrollReconciliation },
      { provide: TOKENS.PAYROLL_P9, useValue: runtime.payrollP9 },
      { provide: TOKENS.PAYROLL_VERIFY_LIMITER, useValue: runtime.payrollVerifyLimiter },
      { provide: TOKENS.TRANSPORT_REPOSITORY, useValue: runtime.transportRepository },
      { provide: TOKENS.TRANSPORT, useValue: runtime.transport },
      { provide: TOKENS.VISITORS_REPOSITORY, useValue: runtime.visitorsRepository },
      { provide: TOKENS.VISITORS, useValue: runtime.visitors },
      { provide: TOKENS.LIBRARY_REPOSITORY, useValue: runtime.libraryRepository },
      { provide: TOKENS.LIBRARY, useValue: runtime.library },
      { provide: TOKENS.INVENTORY_REPOSITORY, useValue: runtime.inventoryRepository },
      { provide: TOKENS.INVENTORY, useValue: runtime.inventory },
      { provide: TOKENS.PROCUREMENT_REPOSITORY, useValue: runtime.procurementRepository },
      { provide: TOKENS.PROCUREMENT, useValue: runtime.procurement },
      { provide: TOKENS.PROCUREMENT_VERIFY_LIMITER, useValue: runtime.procurementVerifyLimiter },
      { provide: TOKENS.AUTH_IP_LIMITER, useValue: runtime.authIpLimiter },
      { provide: TOKENS.LOGIN_ACCOUNT_LIMITER, useValue: runtime.loginAccountLimiter },
      { provide: AUTH_CONTEXT_RESOLVER, useValue: runtime.authContextResolver },
      { provide: AUDIT_CONTRACT, useValue: runtime.audit },
      { provide: RBAC_CONTRACT, useValue: runtime.rbac },
      { provide: IDENTITY_CONTRACT, useValue: runtime.identity },
      { provide: ORGANIZATIONS_CONTRACT, useValue: runtime.organizations },
      { provide: MEMBERSHIPS_CONTRACT, useValue: runtime.memberships },
      { provide: AUTHZ_CONTRACT, useValue: runtime.authz },
      { provide: AUTH_CONTRACT, useValue: runtime.auth },
      { provide: STUDENTS_CONTRACT, useValue: runtime.students },
      { provide: ADMISSIONS_CONTRACT, useValue: runtime.admissions },
      { provide: ACADEMICS_CONTRACT, useValue: runtime.academics },
      { provide: ASSIGNMENTS_CONTRACT, useValue: runtime.assignments },
      { provide: BILLING_CONTRACT, useValue: runtime.billing },
      { provide: FINANCE_CONTRACT, useValue: runtime.financeInvoicing },
      { provide: PARENT_CONTRACT, useValue: runtime.parent },
      { provide: EXAMS_CONTRACT, useValue: runtime.exams },
      { provide: ATTENDANCE_CONTRACT, useValue: runtime.attendance },
      { provide: STAFF_CONTRACT, useValue: runtime.staff },
      { provide: MAIL_CONTRACT, useValue: runtime.mail },
      { provide: SIGNATURES_CONTRACT, useValue: runtime.signatures },
      { provide: LEDGER_CONTRACT, useValue: runtime.ledger },
      { provide: PAYROLL_CONTRACT, useValue: runtime.payroll },
      { provide: TRANSPORT_CONTRACT, useValue: runtime.transport },
      { provide: VISITORS_CONTRACT, useValue: runtime.visitors },
      { provide: LIBRARY_CONTRACT, useValue: runtime.library },
      { provide: INVENTORY_CONTRACT, useValue: runtime.inventory },
      { provide: PROCUREMENT_CONTRACT, useValue: runtime.procurement },
    ];

    return {
      module: CoreModule,
      providers,
      exports: [
        TOKENS.CONFIG,
        TOKENS.DB,
        TOKENS.EVENTS,
        TOKENS.AUDIT,
        TOKENS.RBAC,
        TOKENS.IDENTITY,
        TOKENS.ORGANIZATIONS,
        TOKENS.MEMBERSHIPS,
        TOKENS.AUTHZ,
        TOKENS.AUTH,
        TOKENS.STUDENTS,
        TOKENS.ADMISSIONS,
        TOKENS.ACADEMICS,
        TOKENS.ASSIGNMENTS,
        TOKENS.ASSIGNMENT_SUBMISSIONS,
        TOKENS.ASSIGNMENT_SETTINGS,
        TOKENS.ASSIGNMENT_ANALYTICS,
        TOKENS.ASSIGNMENT_AUDIT,
        TOKENS.ASSIGNMENT_EXPORTS,
        TOKENS.ASSIGNMENT_WORKERS,
        TOKENS.BILLING,
        TOKENS.FINANCE_REPOSITORY,
        TOKENS.FINANCE_CHANNELS,
        TOKENS.FINANCE_INVOICING,
        TOKENS.FINANCE_RECONCILIATION,
        TOKENS.FINANCE_ADJUSTMENTS,
        TOKENS.FINANCE_PDF,
        TOKENS.FINANCE_REPORTING,
        TOKENS.FINANCE_EXPORTS,
        TOKENS.FINANCE_REMINDERS,
        TOKENS.PARENT,
        TOKENS.PARENT_WORKER,
        TOKENS.PARENT_PDF,
        TOKENS.EXAMS,
        TOKENS.EXAMS_REPOSITORY,
        TOKENS.EXAMS_PDF,
        TOKENS.EXAMS_WORKER,
        TOKENS.EXAMS_VERIFY_LIMITER,
        TOKENS.ATTENDANCE,
        TOKENS.ATTENDANCE_WORKER,
        TOKENS.STAFF,
        TOKENS.STAFF_COMPLIANCE_WORKER,
        TOKENS.MAIL,
        TOKENS.SIGNATURES,
        TOKENS.SIGNATURES_REPOSITORY,
        TOKENS.SIGNATURES_STORAGE,
        TOKENS.LEDGER_REPOSITORY,
        TOKENS.LEDGER,
        TOKENS.PAYROLL_REPOSITORY,
        TOKENS.PAYROLL_STORAGE,
        TOKENS.PAYROLL_PDF,
        TOKENS.PAYROLL_WORKER,
        TOKENS.PAYROLL,
        TOKENS.PAYROLL_DISBURSEMENT,
        TOKENS.PAYROLL_RECONCILIATION,
        TOKENS.PAYROLL_P9,
        TOKENS.PAYROLL_VERIFY_LIMITER,
        TOKENS.TRANSPORT_REPOSITORY,
        TOKENS.TRANSPORT,
        TOKENS.VISITORS_REPOSITORY,
        TOKENS.VISITORS,
        TOKENS.LIBRARY_REPOSITORY,
        TOKENS.LIBRARY,
        TOKENS.INVENTORY_REPOSITORY,
        TOKENS.INVENTORY,
        TOKENS.PROCUREMENT_REPOSITORY,
        TOKENS.PROCUREMENT,
        TOKENS.PROCUREMENT_VERIFY_LIMITER,
        TOKENS.AUTH_IP_LIMITER,
        TOKENS.LOGIN_ACCOUNT_LIMITER,
        AUTH_CONTEXT_RESOLVER,
        AUDIT_CONTRACT,
        RBAC_CONTRACT,
        IDENTITY_CONTRACT,
        ORGANIZATIONS_CONTRACT,
        MEMBERSHIPS_CONTRACT,
        AUTHZ_CONTRACT,
        AUTH_CONTRACT,
        STUDENTS_CONTRACT,
        ADMISSIONS_CONTRACT,
        ACADEMICS_CONTRACT,
        ASSIGNMENTS_CONTRACT,
        BILLING_CONTRACT,
        FINANCE_CONTRACT,
        PARENT_CONTRACT,
        EXAMS_CONTRACT,
        ATTENDANCE_CONTRACT,
        STAFF_CONTRACT,
        MAIL_CONTRACT,
        SIGNATURES_CONTRACT,
        LEDGER_CONTRACT,
        PAYROLL_CONTRACT,
        TRANSPORT_CONTRACT,
        VISITORS_CONTRACT,
        LIBRARY_CONTRACT,
        INVENTORY_CONTRACT,
        PROCUREMENT_CONTRACT,
      ],
    };
  }
}
