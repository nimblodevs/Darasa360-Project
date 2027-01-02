import crypto from 'node:crypto';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import { buildLpoPdf } from './procurement-pdf.ts';
import type { ProcurementRepository } from './procurement.repository.ts';
import type {
  ProcurementBudgetRecord,
  ProcurementBudgetView,
  ProcurementGrnLineRecord,
  ProcurementGrnRecord,
  ProcurementLpoLineRecord,
  ProcurementLpoRecord,
  ProcurementLpoWithLines,
  ProcurementPaymentMethod,
  ProcurementRequisitionRecord,
  ProcurementRfqBidRecord,
  ProcurementRfqRecord,
  ProcurementRfqWithBids,
  ProcurementVendorCategory,
  ProcurementVendorInvoiceRecord,
  ProcurementVendorRecord,
  ProcurementVendorStatus,
  ProcurementWhtRatePct,
} from './procurement.types.ts';
import { evaluateThreeWayMatch } from './three-way-match.engine.ts';

export interface ProcurementActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

const DEFAULT_RFQ_THRESHOLD_CENTS = 5_000_000; // KES 50,000

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysUntil(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.UTC(y, (m || 1) - 1, d || 1) - todayUtc) / 86_400_000);
}

export class ProcurementService {
  constructor(
    private readonly repo: ProcurementRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private resolveDefaultCampusId(schoolId: string, provided?: string): string {
    if (provided) return provided;
    const campus = this.repo
      .getDb()
      .tables.campuses.find((c) => c.schoolId === schoolId && c.deletedAt === null);
    if (!campus) throw new ApiError(400, 'CAMPUS_REQUIRED', 'A valid campus is required.');
    return campus.id;
  }

  private resolveSchoolName(schoolId: string): string {
    return (
      this.repo.getDb().tables.schools.find((s) => s.id === schoolId)?.name ??
      'Darasa360 School'
    );
  }

  private assertCampus(allowedCampusIds: string[] | null, campusId: string): void {
    if (allowedCampusIds !== null && !allowedCampusIds.includes(campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus.');
    }
  }

  private toBudgetView(b: ProcurementBudgetRecord): ProcurementBudgetView {
    const availableCents = b.allocatedCents - b.encumberedCents - b.spentCents;
    const utilized = b.encumberedCents + b.spentCents;
    const utilizationPct =
      b.allocatedCents > 0 ? Math.min(100, Math.round((utilized / b.allocatedCents) * 1000) / 10) : 0;
    return { ...b, availableCents, utilizationPct };
  }

  private hydrateLpo(lpo: ProcurementLpoRecord): ProcurementLpoWithLines {
    const lines = this.repo.store.lpoLines.filter((l) => l.lpoId === lpo.id);
    return { ...lpo, lines };
  }

  private hydrateRfq(rfq: ProcurementRfqRecord): ProcurementRfqWithBids {
    const bids = this.repo.store.rfqBids
      .filter((b) => b.rfqId === rfq.id)
      .sort((a, b) => a.quotedTotalCents - b.quotedTotalCents);
    return {
      ...rfq,
      bids,
      lowestBidId: bids[0]?.id ?? null,
    };
  }

  private computeLpoHash(lpo: ProcurementLpoRecord, lines: ProcurementLpoLineRecord[]): string {
    const payload = JSON.stringify({
      lpoNumber: lpo.lpoNumber,
      schoolId: lpo.schoolId,
      vendorKraPin: lpo.vendorKraPin,
      voteheadCode: lpo.voteheadCode,
      totalCents: lpo.totalCents,
      approvedAt: lpo.approvedAt,
      lines: lines.map((l) => [l.description, l.quantityOrdered, l.unitPriceCents]),
    });
    return crypto.createHash('sha256').update(payload).digest('hex');
  }

  // ---- Dashboard Summary ----
  public getSummary(schoolId: string, allowedCampusIds: string[] | null) {
    const budgets = this.listBudgets(schoolId, allowedCampusIds);
    const lpos = this.listLpos(schoolId, allowedCampusIds);
    const invoices = this.listInvoices(schoolId, allowedCampusIds);
    const vendors = this.listVendors(schoolId);
    const requisitions = this.listRequisitions(schoolId, allowedCampusIds);

    return {
      totalAllocatedCents: budgets.reduce((s, b) => s + b.allocatedCents, 0),
      totalEncumberedCents: budgets.reduce((s, b) => s + b.encumberedCents, 0),
      totalSpentCents: budgets.reduce((s, b) => s + b.spentCents, 0),
      totalAvailableCents: budgets.reduce((s, b) => s + b.availableCents, 0),
      activeLposCount: lpos.filter((l) =>
        ['APPROVED', 'ISSUED_TO_VENDOR', 'PARTIALLY_DELIVERED'].includes(l.status)
      ).length,
      pendingApprovalLposCount: lpos.filter((l) => l.status === 'SUBMITTED').length,
      pendingRequisitionsCount: requisitions.filter((r) => r.status === 'SUBMITTED').length,
      pendingInvoicesCount: invoices.filter((i) => i.status !== 'PAID').length,
      expiredTccVendorsCount: vendors.filter((v) => v.isTccExpired).length,
    };
  }

  // ---- Vendors ----
  public listVendors(schoolId: string) {
    return this.repo.store.vendors
      .filter((v) => v.schoolId === schoolId)
      .map((v) => {
        const daysToTccExpiry = daysUntil(v.taxComplianceCertExpiry);
        return {
          ...v,
          daysToTccExpiry,
          isTccExpired: daysToTccExpiry < 0,
          isTccExpiringSoon: daysToTccExpiry >= 0 && daysToTccExpiry <= 30,
        };
      })
      .sort((a, b) => a.legalName.localeCompare(b.legalName));
  }

  public createVendor(
    actor: ProcurementActorMeta,
    input: {
      legalName: string;
      tradingName?: string;
      kraPin: string;
      isEtimsRegistered: boolean;
      vatRegistered: boolean;
      taxComplianceCertNumber?: string | null;
      taxComplianceCertExpiry: string;
      contactPerson?: string | null;
      phone?: string | null;
      email?: string | null;
      bankCode?: string | null;
      branchCode?: string | null;
      bankAccountNumber?: string | null;
      bankName?: string | null;
      mpesaPaybillNumber?: string | null;
      mpesaAccountRef?: string | null;
      mpesaTillNumber?: string | null;
      categories: ProcurementVendorCategory[];
    }
  ): ProcurementVendorRecord {
    const kraPin = input.kraPin.toUpperCase();
    if (
      this.repo.store.vendors.some(
        (v) => v.schoolId === actor.schoolId && v.kraPin === kraPin
      )
    ) {
      throw new ApiError(409, 'VENDOR_KRA_PIN_EXISTS', `Vendor with KRA PIN ${kraPin} already exists.`);
    }
    const seq = this.repo.store.vendors.filter((v) => v.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const record: ProcurementVendorRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      vendorCode: `VND-${String(seq).padStart(4, '0')}`,
      legalName: input.legalName,
      tradingName: input.tradingName ?? input.legalName,
      kraPin,
      isEtimsRegistered: input.isEtimsRegistered,
      vatRegistered: input.vatRegistered,
      taxComplianceCertNumber: input.taxComplianceCertNumber ?? null,
      taxComplianceCertExpiry: input.taxComplianceCertExpiry,
      contactPerson: input.contactPerson ?? null,
      phone: input.phone ?? null,
      email: input.email || null,
      bankCode: input.bankCode ?? null,
      branchCode: input.branchCode ?? null,
      bankAccountNumber: input.bankAccountNumber ?? null,
      bankName: input.bankName ?? null,
      mpesaPaybillNumber: input.mpesaPaybillNumber ?? null,
      mpesaAccountRef: input.mpesaAccountRef ?? null,
      mpesaTillNumber: input.mpesaTillNumber ?? null,
      categories: input.categories,
      status: 'ACTIVE',
      blacklistReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.vendors.push(record);
    this.repo.persist();
    return record;
  }

  public updateVendorStatus(
    actor: ProcurementActorMeta,
    vendorId: string,
    input: { status: ProcurementVendorStatus; blacklistReason?: string | null }
  ): ProcurementVendorRecord {
    const vendor = this.repo.store.vendors.find(
      (v) => v.id === vendorId && v.schoolId === actor.schoolId
    );
    if (!vendor) throw new ApiError(404, 'VENDOR_NOT_FOUND', 'Vendor not found.');
    vendor.status = input.status;
    vendor.blacklistReason = input.status === 'BLACKLISTED' ? input.blacklistReason ?? null : null;
    vendor.updatedAt = new Date().toISOString();
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: null,
      actorUserId: actor.actorUserId,
      action: 'procurement.vendor.status_updated',
      entityType: 'procurement_vendor',
      entityId: vendor.id,
      metadata: { vendorCode: vendor.vendorCode, status: input.status },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return vendor;
  }

  // ---- Budgets ----
  public listBudgets(schoolId: string, allowedCampusIds: string[] | null): ProcurementBudgetView[] {
    return this.repo.store.budgets
      .filter(
        (b) =>
          b.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(b.campusId))
      )
      .map((b) => this.toBudgetView(b))
      .sort((a, b) => a.voteheadCode.localeCompare(b.voteheadCode));
  }

  public createBudget(
    actor: ProcurementActorMeta,
    input: {
      campusId?: string;
      academicYear: number;
      termLabel: string;
      voteheadCode: string;
      voteheadName: string;
      glExpenseAccountCode: string;
      allocatedCents: number;
    }
  ): ProcurementBudgetView {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const existing = this.repo.store.budgets.find(
      (b) =>
        b.schoolId === actor.schoolId &&
        b.campusId === campusId &&
        b.academicYear === input.academicYear &&
        b.termLabel === input.termLabel &&
        b.voteheadCode === input.voteheadCode
    );
    if (existing) {
      existing.allocatedCents = input.allocatedCents;
      existing.voteheadName = input.voteheadName;
      existing.glExpenseAccountCode = input.glExpenseAccountCode;
      existing.updatedAt = new Date().toISOString();
      this.repo.persist();
      return this.toBudgetView(existing);
    }
    const now = new Date().toISOString();
    const record: ProcurementBudgetRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      academicYear: input.academicYear,
      termLabel: input.termLabel,
      voteheadCode: input.voteheadCode,
      voteheadName: input.voteheadName,
      glExpenseAccountCode: input.glExpenseAccountCode,
      allocatedCents: input.allocatedCents,
      encumberedCents: 0,
      spentCents: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.budgets.push(record);
    this.repo.persist();
    return this.toBudgetView(record);
  }

  // ---- Requisitions ----
  public listRequisitions(
    schoolId: string,
    allowedCampusIds: string[] | null
  ): ProcurementRequisitionRecord[] {
    return this.repo.store.requisitions
      .filter(
        (r) =>
          r.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(r.campusId))
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createRequisition(
    actor: ProcurementActorMeta,
    input: {
      campusId?: string;
      departmentCode: string;
      voteheadCode: string;
      title: string;
      justification: string;
      lines: Array<{
        itemId?: string | null;
        storeId?: string | null;
        description: string;
        unitOfMeasure: string;
        quantity: number;
        estimatedUnitPriceCents: number;
      }>;
    }
  ): ProcurementRequisitionRecord {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const seq = this.repo.store.requisitions.filter((r) => r.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const lines = input.lines.map((l) => ({
      id: generateUuid(),
      itemId: l.itemId ?? null,
      storeId: l.storeId ?? null,
      description: l.description,
      unitOfMeasure: l.unitOfMeasure,
      quantity: l.quantity,
      estimatedUnitPriceCents: l.estimatedUnitPriceCents,
      estimatedTotalCents: Math.round(l.quantity * l.estimatedUnitPriceCents),
    }));
    const record: ProcurementRequisitionRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      requisitionNumber: `REQ-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      departmentCode: input.departmentCode,
      voteheadCode: input.voteheadCode,
      title: input.title,
      justification: input.justification,
      lines,
      estimatedTotalCents: lines.reduce((s, l) => s + l.estimatedTotalCents, 0),
      status: 'DRAFT',
      requestedByUserId: actor.actorUserId,
      submittedAt: null,
      reviewedByUserId: null,
      reviewedAt: null,
      returnReason: null,
      linkedRfqId: null,
      linkedLpoId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.requisitions.push(record);
    this.repo.persist();
    return record;
  }

  public transitionRequisition(
    actor: ProcurementActorMeta,
    requisitionId: string,
    action: 'SUBMIT' | 'RETURN' | 'APPROVE' | 'REJECT',
    reason?: string | null
  ): ProcurementRequisitionRecord {
    const req = this.repo.store.requisitions.find(
      (r) => r.id === requisitionId && r.schoolId === actor.schoolId
    );
    if (!req) throw new ApiError(404, 'REQUISITION_NOT_FOUND', 'Requisition not found.');
    const now = new Date().toISOString();

    if (action === 'SUBMIT') {
      if (!['DRAFT', 'RETURNED'].includes(req.status)) {
        throw new ApiError(409, 'INVALID_TRANSITION', `Cannot submit requisition in ${req.status} state.`);
      }
      req.status = 'SUBMITTED';
      req.submittedAt = now;
      req.returnReason = null;
    } else if (action === 'RETURN') {
      if (req.status !== 'SUBMITTED') {
        throw new ApiError(409, 'INVALID_TRANSITION', 'Only submitted requisitions can be returned.');
      }
      req.status = 'RETURNED';
      req.returnReason = reason?.trim() || 'Returned for clarification.';
      req.reviewedByUserId = actor.actorUserId;
      req.reviewedAt = now;
    } else if (action === 'APPROVE') {
      if (req.status !== 'SUBMITTED') {
        throw new ApiError(409, 'INVALID_TRANSITION', 'Only submitted requisitions can be approved.');
      }
      req.status = 'APPROVED';
      req.reviewedByUserId = actor.actorUserId;
      req.reviewedAt = now;
    } else {
      if (req.status !== 'SUBMITTED') {
        throw new ApiError(409, 'INVALID_TRANSITION', 'Only submitted requisitions can be rejected.');
      }
      req.status = 'REJECTED';
      req.returnReason = reason?.trim() || 'Rejected.';
      req.reviewedByUserId = actor.actorUserId;
      req.reviewedAt = now;
    }

    req.updatedAt = now;
    this.repo.persist();
    return req;
  }

  // ---- RFQs & Bid Comparison Matrix ----
  public listRfqs(schoolId: string, allowedCampusIds: string[] | null): ProcurementRfqWithBids[] {
    return this.repo.store.rfqs
      .filter(
        (r) =>
          r.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(r.campusId))
      )
      .map((r) => this.hydrateRfq(r))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createRfq(
    actor: ProcurementActorMeta,
    input: {
      campusId?: string;
      requisitionId?: string | null;
      voteheadCode: string;
      title: string;
      closingDate: string;
      estimatedTotalCents: number;
      minBidsRequired?: number;
    }
  ): ProcurementRfqWithBids {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const seq = this.repo.store.rfqs.filter((r) => r.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const minBidsRequired =
      input.minBidsRequired ?? (input.estimatedTotalCents > DEFAULT_RFQ_THRESHOLD_CENTS ? 3 : 1);

    const record: ProcurementRfqRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      rfqNumber: `RFQ-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      requisitionId: input.requisitionId ?? null,
      voteheadCode: input.voteheadCode,
      title: input.title,
      closingDate: input.closingDate,
      estimatedTotalCents: input.estimatedTotalCents,
      minBidsRequired,
      status: 'OPEN',
      awardedBidId: null,
      awardedVendorId: null,
      awardJustification: null,
      createdByUserId: actor.actorUserId,
      awardedByUserId: null,
      awardedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.rfqs.push(record);
    if (input.requisitionId) {
      const req = this.repo.store.requisitions.find((r) => r.id === input.requisitionId);
      if (req) req.linkedRfqId = record.id;
    }
    this.repo.persist();
    return this.hydrateRfq(record);
  }

  public addRfqBid(
    actor: ProcurementActorMeta,
    rfqId: string,
    input: {
      vendorId: string;
      quotedSubtotalCents: number;
      vatIncluded: boolean;
      deliveryLeadDays: number;
      warrantyTerms?: string | null;
      quotationRef: string;
    }
  ): ProcurementRfqWithBids {
    const rfq = this.repo.store.rfqs.find(
      (r) => r.id === rfqId && r.schoolId === actor.schoolId
    );
    if (!rfq) throw new ApiError(404, 'RFQ_NOT_FOUND', 'RFQ not found.');
    if (rfq.status === 'AWARDED' || rfq.status === 'CANCELLED') {
      throw new ApiError(409, 'RFQ_CLOSED', `RFQ is already ${rfq.status}.`);
    }
    const vendor = this.repo.store.vendors.find(
      (v) => v.id === input.vendorId && v.schoolId === actor.schoolId
    );
    if (!vendor) throw new ApiError(404, 'VENDOR_NOT_FOUND', 'Vendor not found.');
    if (vendor.status === 'BLACKLISTED') {
      throw new ApiError(409, 'VENDOR_BLACKLISTED', `Cannot accept quote from blacklisted vendor ${vendor.legalName}.`);
    }

    const vatCents = input.vatIncluded && vendor.vatRegistered
      ? Math.round(input.quotedSubtotalCents * 0.16)
      : 0;
    const bid: ProcurementRfqBidRecord = {
      id: generateUuid(),
      rfqId: rfq.id,
      schoolId: actor.schoolId,
      vendorId: vendor.id,
      vendorName: vendor.legalName,
      vendorKraPin: vendor.kraPin,
      quotedSubtotalCents: input.quotedSubtotalCents,
      vatIncluded: input.vatIncluded,
      vatCents,
      quotedTotalCents: input.quotedSubtotalCents + vatCents,
      deliveryLeadDays: input.deliveryLeadDays,
      warrantyTerms: input.warrantyTerms ?? null,
      quotationRef: input.quotationRef,
      submittedAt: new Date().toISOString(),
    };
    this.repo.store.rfqBids.push(bid);
    rfq.status = 'EVALUATING';
    rfq.updatedAt = bid.submittedAt;
    this.repo.persist();
    return this.hydrateRfq(rfq);
  }

  public awardRfq(
    actor: ProcurementActorMeta,
    rfqId: string,
    input: { bidId: string; awardJustification?: string | null }
  ): ProcurementRfqWithBids {
    const rfq = this.repo.store.rfqs.find(
      (r) => r.id === rfqId && r.schoolId === actor.schoolId
    );
    if (!rfq) throw new ApiError(404, 'RFQ_NOT_FOUND', 'RFQ not found.');
    if (rfq.status === 'AWARDED') {
      throw new ApiError(409, 'RFQ_ALREADY_AWARDED', 'RFQ has already been awarded.');
    }
    const hydrated = this.hydrateRfq(rfq);
    if (hydrated.bids.length < rfq.minBidsRequired) {
      throw new ApiError(
        409,
        'INSUFFICIENT_QUOTES',
        `At least ${rfq.minBidsRequired} competitive supplier quotes are required before awarding this RFQ (received ${hydrated.bids.length}).`
      );
    }
    const chosen = hydrated.bids.find((b) => b.id === input.bidId);
    if (!chosen) throw new ApiError(404, 'BID_NOT_FOUND', 'Bid not found for this RFQ.');

    const isLowest = hydrated.lowestBidId === chosen.id;
    if (!isLowest && (!input.awardJustification || input.awardJustification.trim().length < 10)) {
      throw new ApiError(
        409,
        'JUSTIFICATION_REQUIRED',
        'A documented justification (at least 10 characters) is required when awarding a non-lowest bidder.'
      );
    }

    rfq.status = 'AWARDED';
    rfq.awardedBidId = chosen.id;
    rfq.awardedVendorId = chosen.vendorId;
    rfq.awardJustification = input.awardJustification?.trim() || 'Lowest compliant quotation selected.';
    rfq.awardedByUserId = actor.actorUserId;
    rfq.awardedAt = new Date().toISOString();
    rfq.updatedAt = rfq.awardedAt;
    this.repo.persist();
    return this.hydrateRfq(rfq);
  }

  // ---- Local Purchase Orders (LPOs) ----
  public listLpos(schoolId: string, allowedCampusIds: string[] | null): ProcurementLpoWithLines[] {
    return this.repo.store.lpos
      .filter(
        (l) =>
          l.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(l.campusId))
      )
      .map((l) => this.hydrateLpo(l))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getLpoPdf(schoolId: string, lpoId: string): { filename: string; buffer: Buffer } {
    const lpo = this.repo.store.lpos.find((l) => l.id === lpoId && l.schoolId === schoolId);
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    const vendor = this.repo.store.vendors.find((v) => v.id === lpo.vendorId);
    return {
      filename: `${lpo.lpoNumber}.pdf`,
      buffer: buildLpoPdf(this.resolveSchoolName(schoolId), this.hydrateLpo(lpo), vendor),
    };
  }

  public getLpoByVerificationHash(verificationHash: string) {
    const normalized = verificationHash.trim().toLowerCase();
    if (normalized.length < 12) {
      throw new ApiError(400, 'INVALID_HASH', 'Verification hash is too short.');
    }
    const lpo = this.repo.store.lpos.find(
      (l) => l.verificationHash && l.verificationHash.toLowerCase().startsWith(normalized)
    );
    if (!lpo) {
      return { verified: false, lpo: null };
    }
    return {
      verified: true,
      lpo: {
        lpoNumber: lpo.lpoNumber,
        schoolName: this.resolveSchoolName(lpo.schoolId),
        vendorName: lpo.vendorName,
        vendorKraPin: lpo.vendorKraPin,
        voteheadCode: lpo.voteheadCode,
        subtotalCents: lpo.subtotalCents,
        vatCents: lpo.vatCents,
        totalCents: lpo.totalCents,
        status: lpo.status,
        approvedAt: lpo.approvedAt,
        expectedDeliveryDate: lpo.expectedDeliveryDate,
        verificationHash: lpo.verificationHash,
        lineCount: this.repo.store.lpoLines.filter((ln) => ln.lpoId === lpo.id).length,
      },
    };
  }

  public createLpo(
    actor: ProcurementActorMeta,
    input: {
      campusId?: string;
      vendorId: string;
      voteheadCode: string;
      requisitionId?: string | null;
      rfqId?: string | null;
      isStockOrder: boolean;
      expenseAccountCode: string;
      expectedDeliveryDate: string;
      termsAndConditions?: string | null;
      lines: Array<{
        itemId?: string | null;
        storeId?: string | null;
        description: string;
        unitOfMeasure: string;
        quantityOrdered: number;
        unitPriceCents: number;
        vatRatePct: number;
      }>;
    }
  ): ProcurementLpoWithLines {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const vendor = this.repo.store.vendors.find(
      (v) => v.id === input.vendorId && v.schoolId === actor.schoolId
    );
    if (!vendor) throw new ApiError(404, 'VENDOR_NOT_FOUND', 'Vendor not found.');
    if (vendor.status !== 'ACTIVE') {
      throw new ApiError(
        409,
        'VENDOR_NOT_ACTIVE',
        `Cannot raise LPO for vendor in ${vendor.status} status.`
      );
    }
    if (daysUntil(vendor.taxComplianceCertExpiry) < 0) {
      throw new ApiError(
        409,
        'VENDOR_TCC_EXPIRED',
        `KRA Tax Compliance Certificate for ${vendor.legalName} expired on ${vendor.taxComplianceCertExpiry}. Update KYC before issuing an LPO.`
      );
    }

    const budget = this.repo.store.budgets.find(
      (b) =>
        b.schoolId === actor.schoolId &&
        b.campusId === campusId &&
        b.voteheadCode === input.voteheadCode
    ) ?? this.repo.store.budgets.find(
      (b) => b.schoolId === actor.schoolId && b.voteheadCode === input.voteheadCode
    ) ?? null;

    const seq = this.repo.store.lpos.filter((l) => l.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const lpoId = generateUuid();

    const lines: ProcurementLpoLineRecord[] = input.lines.map((l) => {
      const sub = Math.round(l.quantityOrdered * l.unitPriceCents);
      const vat = Math.round((sub * l.vatRatePct) / 100);
      return {
        id: generateUuid(),
        lpoId,
        itemId: l.itemId ?? null,
        storeId: l.storeId ?? null,
        description: l.description,
        unitOfMeasure: l.unitOfMeasure,
        quantityOrdered: l.quantityOrdered,
        quantityDelivered: 0,
        unitPriceCents: l.unitPriceCents,
        vatRatePct: l.vatRatePct,
        lineSubtotalCents: sub,
        lineVatCents: vat,
        lineTotalCents: sub + vat,
      };
    });

    const subtotalCents = lines.reduce((s, l) => s + l.lineSubtotalCents, 0);
    const vatCents = lines.reduce((s, l) => s + l.lineVatCents, 0);
    const totalCents = subtotalCents + vatCents;

    if (budget) {
      const available = budget.allocatedCents - budget.encumberedCents - budget.spentCents;
      if (totalCents > available) {
        throw new ApiError(
          409,
          'INSUFFICIENT_BUDGET',
          `Votehead ${budget.voteheadCode} has KES ${(available / 100).toFixed(2)} available, insufficient for LPO of KES ${(totalCents / 100).toFixed(2)}.`
        );
      }
    }

    const lpo: ProcurementLpoRecord = {
      id: lpoId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      lpoNumber: `LPO-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      vendorId: vendor.id,
      vendorName: vendor.legalName,
      vendorKraPin: vendor.kraPin,
      budgetId: budget?.id ?? null,
      voteheadCode: input.voteheadCode,
      requisitionId: input.requisitionId ?? null,
      rfqId: input.rfqId ?? null,
      isStockOrder: input.isStockOrder,
      expenseAccountCode: input.expenseAccountCode || budget?.glExpenseAccountCode || '5410',
      expectedDeliveryDate: input.expectedDeliveryDate,
      termsAndConditions: input.termsAndConditions ?? 'Deliver with original Delivery Note and valid KRA eTIMS Tax Invoice.',
      subtotalCents,
      vatCents,
      totalCents,
      encumberedCents: 0,
      status: 'DRAFT',
      verificationHash: null,
      createdByUserId: actor.actorUserId,
      submittedByUserId: null,
      submittedAt: null,
      returnedByUserId: null,
      returnedAt: null,
      returnReason: null,
      approvedByUserId: null,
      approvedAt: null,
      issuedAt: null,
      cancelledReason: null,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.store.lpos.push(lpo);
    this.repo.store.lpoLines.push(...lines);
    if (input.requisitionId) {
      const req = this.repo.store.requisitions.find((r) => r.id === input.requisitionId);
      if (req) req.linkedLpoId = lpo.id;
    }
    this.repo.persist();
    return { ...lpo, lines };
  }

  public submitLpo(actor: ProcurementActorMeta, lpoId: string): ProcurementLpoWithLines {
    const lpo = this.repo.store.lpos.find((l) => l.id === lpoId && l.schoolId === actor.schoolId);
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    if (!['DRAFT', 'RETURNED'].includes(lpo.status)) {
      throw new ApiError(409, 'INVALID_LPO_STATUS', `Cannot submit LPO from ${lpo.status} status.`);
    }
    const now = new Date().toISOString();
    lpo.status = 'SUBMITTED';
    lpo.submittedByUserId = actor.actorUserId;
    lpo.submittedAt = now;
    lpo.returnReason = null;
    lpo.updatedAt = now;
    this.repo.persist();
    return this.hydrateLpo(lpo);
  }

  public returnLpo(actor: ProcurementActorMeta, lpoId: string, reason?: string | null): ProcurementLpoWithLines {
    const lpo = this.repo.store.lpos.find((l) => l.id === lpoId && l.schoolId === actor.schoolId);
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    if (lpo.status !== 'SUBMITTED') {
      throw new ApiError(409, 'INVALID_LPO_STATUS', 'Only submitted LPOs can be returned.');
    }
    const now = new Date().toISOString();
    lpo.status = 'RETURNED';
    lpo.returnedByUserId = actor.actorUserId;
    lpo.returnedAt = now;
    lpo.returnReason = reason?.trim() || 'Returned for revision.';
    lpo.updatedAt = now;
    this.repo.persist();
    return this.hydrateLpo(lpo);
  }

  public approveLpo(actor: ProcurementActorMeta, lpoId: string): ProcurementLpoWithLines {
    const lpo = this.repo.store.lpos.find((l) => l.id === lpoId && l.schoolId === actor.schoolId);
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    if (lpo.status !== 'SUBMITTED') {
      throw new ApiError(409, 'INVALID_LPO_STATUS', 'Only submitted LPOs can be approved.');
    }
    if (lpo.createdByUserId === actor.actorUserId) {
      throw new ApiError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Segregation of duties: the preparer cannot approve their own Local Purchase Order.'
      );
    }

    const vendor = this.repo.store.vendors.find((v) => v.id === lpo.vendorId);
    if (vendor && vendor.status !== 'ACTIVE') {
      throw new ApiError(409, 'VENDOR_NOT_ACTIVE', `Vendor is ${vendor.status}.`);
    }
    if (vendor && daysUntil(vendor.taxComplianceCertExpiry) < 0) {
      throw new ApiError(
        409,
        'VENDOR_TCC_EXPIRED',
        `KRA TCC expired on ${vendor.taxComplianceCertExpiry}. Cannot approve LPO.`
      );
    }

    // Lock budget encumbrance atomically
    if (lpo.budgetId) {
      const budget = this.repo.store.budgets.find((b) => b.id === lpo.budgetId);
      if (budget) {
        const available = budget.allocatedCents - budget.encumberedCents - budget.spentCents;
        if (lpo.totalCents > available) {
          throw new ApiError(
            409,
            'INSUFFICIENT_BUDGET',
            `Votehead ${budget.voteheadCode} lacks sufficient available funds (KES ${(available / 100).toFixed(2)}).`
          );
        }
        budget.encumberedCents += lpo.totalCents;
        budget.updatedAt = new Date().toISOString();
        lpo.encumberedCents = lpo.totalCents;
      }
    }

    const now = new Date().toISOString();
    lpo.status = 'APPROVED';
    lpo.approvedByUserId = actor.actorUserId;
    lpo.approvedAt = now;
    lpo.updatedAt = now;
    const lines = this.repo.store.lpoLines.filter((l) => l.lpoId === lpo.id);
    lpo.verificationHash = this.computeLpoHash(lpo, lines);
    this.repo.persist();

    this.events.emit({
      name: 'procurement.lpo_approved',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: lpo.campusId,
      payload: {
        lpoId: lpo.id,
        lpoNumber: lpo.lpoNumber,
        vendorId: lpo.vendorId,
        vendorName: lpo.vendorName,
        totalCents: lpo.totalCents,
        verificationHash: lpo.verificationHash,
      },
    });

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: lpo.campusId,
      actorUserId: actor.actorUserId,
      action: 'procurement.lpo.approved',
      entityType: 'procurement_lpo',
      entityId: lpo.id,
      metadata: { lpoNumber: lpo.lpoNumber, totalCents: lpo.totalCents },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    return { ...lpo, lines };
  }

  public issueLpoToVendor(actor: ProcurementActorMeta, lpoId: string): ProcurementLpoWithLines {
    const lpo = this.repo.store.lpos.find((l) => l.id === lpoId && l.schoolId === actor.schoolId);
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    if (lpo.status !== 'APPROVED') {
      throw new ApiError(409, 'INVALID_LPO_STATUS', 'Only approved LPOs can be issued to a vendor.');
    }
    const now = new Date().toISOString();
    lpo.status = 'ISSUED_TO_VENDOR';
    lpo.issuedAt = now;
    lpo.updatedAt = now;
    this.repo.persist();
    return this.hydrateLpo(lpo);
  }

  // ---- Goods Received Notes (GRNs) ----
  public listGrns(schoolId: string, allowedCampusIds: string[] | null): ProcurementGrnRecord[] {
    return this.repo.store.grns
      .filter(
        (g) =>
          g.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(g.campusId))
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createGrn(
    actor: ProcurementActorMeta,
    input: {
      lpoId: string;
      deliveryNoteRef: string;
      receivedDate?: string;
      notes?: string | null;
      lines: Array<{
        lpoLineId: string;
        quantityDelivered: number;
        quantityRejected: number;
        rejectionReason?: string | null;
        storeId?: string | null;
        batchNumber?: string | null;
        expiryDate?: string | null;
      }>;
    }
  ): ProcurementGrnRecord {
    const lpo = this.repo.store.lpos.find(
      (l) => l.id === input.lpoId && l.schoolId === actor.schoolId
    );
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');
    if (!['APPROVED', 'ISSUED_TO_VENDOR', 'PARTIALLY_DELIVERED'].includes(lpo.status)) {
      throw new ApiError(
        409,
        'LPO_NOT_RECEIVABLE',
        `Cannot record goods receipt for an LPO in ${lpo.status} status.`
      );
    }

    const lpoLines = this.repo.store.lpoLines.filter((l) => l.lpoId === lpo.id);
    const grnLines: ProcurementGrnLineRecord[] = [];
    let totalAcceptedValueCents = 0;

    for (const item of input.lines) {
      const lpoLine = lpoLines.find((l) => l.id === item.lpoLineId);
      if (!lpoLine) {
        throw new ApiError(404, 'LPO_LINE_NOT_FOUND', `LPO line ${item.lpoLineId} not found.`);
      }
      const quantityAccepted = Math.max(
        0,
        Number((item.quantityDelivered - item.quantityRejected).toFixed(3))
      );
      lpoLine.quantityDelivered = Number(
        (lpoLine.quantityDelivered + quantityAccepted).toFixed(3)
      );
      totalAcceptedValueCents += Math.round(quantityAccepted * lpoLine.unitPriceCents);

      grnLines.push({
        lpoLineId: lpoLine.id,
        itemId: lpoLine.itemId,
        storeId: item.storeId ?? lpoLine.storeId,
        description: lpoLine.description,
        quantityOrdered: lpoLine.quantityOrdered,
        quantityDelivered: item.quantityDelivered,
        quantityRejected: item.quantityRejected,
        quantityAccepted,
        unitPriceCents: lpoLine.unitPriceCents,
        rejectionReason: item.rejectionReason ?? null,
        batchNumber: item.batchNumber ?? null,
        expiryDate: item.expiryDate ?? null,
      });
    }

    const allDelivered = lpoLines.every((l) => l.quantityDelivered >= l.quantityOrdered);
    const now = new Date().toISOString();
    lpo.status = allDelivered ? 'FULLY_DELIVERED' : 'PARTIALLY_DELIVERED';
    lpo.updatedAt = now;

    const seq = this.repo.store.grns.filter((g) => g.schoolId === actor.schoolId).length + 1;
    const grn: ProcurementGrnRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: lpo.campusId,
      grnNumber: `GRN-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      lpoId: lpo.id,
      lpoNumber: lpo.lpoNumber,
      vendorId: lpo.vendorId,
      vendorName: lpo.vendorName,
      deliveryNoteRef: input.deliveryNoteRef,
      receivedDate: input.receivedDate ?? todayYmd(),
      receivedByUserId: actor.actorUserId,
      lines: grnLines,
      totalAcceptedValueCents,
      notes: input.notes ?? null,
      createdAt: now,
    };

    this.repo.store.grns.push(grn);
    this.repo.persist();

    // Emit event for InventoryService to receive stock & recalculate WAC
    if (lpo.isStockOrder) {
      this.events.emit({
        name: 'procurement.grn_approved',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: lpo.campusId,
        payload: {
          grnId: grn.id,
          grnNumber: grn.grnNumber,
          lpoId: lpo.id,
          lpoNumber: lpo.lpoNumber,
          lines: grnLines.map((gl) => ({
            itemId: gl.itemId,
            storeId: gl.storeId,
            quantityAccepted: gl.quantityAccepted,
            unitCostCents: gl.unitPriceCents,
            batchNumber: gl.batchNumber,
            expiryDate: gl.expiryDate,
            description: gl.description,
          })),
        },
      });
    }

    return grn;
  }

  // ---- KRA eTIMS Invoices & Three-Way Match ----
  public listInvoices(
    schoolId: string,
    allowedCampusIds: string[] | null
  ): ProcurementVendorInvoiceRecord[] {
    return this.repo.store.invoices
      .filter(
        (i) =>
          i.schoolId === schoolId &&
          (allowedCampusIds === null || allowedCampusIds.includes(i.campusId))
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public matchInvoice(
    actor: ProcurementActorMeta,
    input: {
      lpoId: string;
      grnId?: string | null;
      etimsControlUnitNumber: string;
      etimsInvoiceNumber: string;
      invoiceDate?: string;
      subtotalCents: number;
      vatCents: number;
      withholdingTaxRatePct: ProcurementWhtRatePct;
      toleranceCents: number;
      notes?: string | null;
      lines: Array<{
        lpoLineId: string;
        invoicedQty: number;
        invoicedUnitPriceCents: number;
      }>;
    }
  ): ProcurementVendorInvoiceRecord {
    const lpo = this.repo.store.lpos.find(
      (l) => l.id === input.lpoId && l.schoolId === actor.schoolId
    );
    if (!lpo) throw new ApiError(404, 'LPO_NOT_FOUND', 'LPO not found.');

    const duplicate = this.repo.store.invoices.find(
      (i) =>
        i.schoolId === actor.schoolId &&
        i.vendorId === lpo.vendorId &&
        i.etimsInvoiceNumber.toLowerCase() === input.etimsInvoiceNumber.toLowerCase()
    );
    if (duplicate) {
      throw new ApiError(
        409,
        'DUPLICATE_ETIMS_INVOICE',
        `eTIMS invoice ${input.etimsInvoiceNumber} is already recorded for ${lpo.vendorName}.`
      );
    }

    const lpoLines = this.repo.store.lpoLines.filter((l) => l.lpoId === lpo.id);
    const grnsForLpo = this.repo.store.grns.filter((g) => g.lpoId === lpo.id);

    const match = evaluateThreeWayMatch({
      lpoLines,
      grnsForLpo,
      invoiceLines: input.lines,
      invoiceSubtotalCents: input.subtotalCents,
      invoiceVatCents: input.vatCents,
      withholdingTaxRatePct: input.withholdingTaxRatePct,
      toleranceCents: input.toleranceCents,
    });

    if (!match.matched) {
      throw new ApiError(
        409,
        'THREE_WAY_MATCH_VARIANCE',
        `Three-way match failed: ${match.variances.join(' ')}`
      );
    }

    // Move budget encumbrance -> actual spent
    if (lpo.budgetId) {
      const budget = this.repo.store.budgets.find((b) => b.id === lpo.budgetId);
      if (budget) {
        const release = Math.min(lpo.encumberedCents, match.grossTotalCents);
        budget.encumberedCents = Math.max(0, budget.encumberedCents - release);
        budget.spentCents += match.grossTotalCents;
        budget.updatedAt = new Date().toISOString();
        lpo.encumberedCents = Math.max(0, lpo.encumberedCents - release);
      }
    }

    const seq = this.repo.store.invoices.filter((i) => i.schoolId === actor.schoolId).length + 1;
    const now = new Date().toISOString();
    const record: ProcurementVendorInvoiceRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: lpo.campusId,
      internalRef: `INV-SUP-${new Date().getUTCFullYear()}-${String(seq).padStart(4, '0')}`,
      lpoId: lpo.id,
      lpoNumber: lpo.lpoNumber,
      grnId: input.grnId ?? grnsForLpo[grnsForLpo.length - 1]?.id ?? null,
      vendorId: lpo.vendorId,
      vendorName: lpo.vendorName,
      vendorKraPin: lpo.vendorKraPin,
      etimsControlUnitNumber: input.etimsControlUnitNumber,
      etimsInvoiceNumber: input.etimsInvoiceNumber,
      invoiceDate: input.invoiceDate ?? todayYmd(),
      subtotalCents: match.invoiceSubtotalCents,
      vatCents: match.invoiceVatCents,
      grossTotalCents: match.grossTotalCents,
      withholdingTaxRatePct: match.withholdingTaxRatePct,
      withholdingTaxCents: match.withholdingTaxCents,
      netPayableCents: match.netPayableCents,
      isStockInvoice: lpo.isStockOrder,
      expenseAccountCode: lpo.expenseAccountCode,
      status: 'MATCHED',
      paymentMethod: null,
      paymentReference: null,
      scheduledPayDate: null,
      matchedByUserId: actor.actorUserId,
      matchedAt: now,
      paidByUserId: null,
      paidAt: null,
      notes: input.notes ?? null,
      createdAt: now,
    };

    this.repo.store.invoices.push(record);
    this.repo.persist();

    // Post double-entry accrual journal via DomainEventBus
    this.events.emit({
      name: 'procurement.invoice_matched',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: lpo.campusId,
      payload: {
        invoiceId: record.id,
        internalRef: record.internalRef,
        lpoNumber: lpo.lpoNumber,
        vendorName: lpo.vendorName,
        etimsInvoiceNumber: record.etimsInvoiceNumber,
        isStockInvoice: record.isStockInvoice,
        expenseAccountCode: record.expenseAccountCode,
        grossTotalCents: record.grossTotalCents,
        withholdingTaxCents: record.withholdingTaxCents,
        netPayableCents: record.netPayableCents,
      },
    });

    return record;
  }

  public payInvoice(
    actor: ProcurementActorMeta,
    invoiceId: string,
    input: {
      paymentMethod: ProcurementPaymentMethod;
      paymentReference: string;
      scheduledPayDate?: string;
    }
  ): ProcurementVendorInvoiceRecord {
    const invoice = this.repo.store.invoices.find(
      (i) => i.id === invoiceId && i.schoolId === actor.schoolId
    );
    if (!invoice) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Vendor invoice not found.');
    if (invoice.status === 'PAID') {
      throw new ApiError(409, 'INVOICE_ALREADY_PAID', 'Vendor invoice is already paid.');
    }

    const now = new Date().toISOString();
    invoice.status = 'PAID';
    invoice.paymentMethod = input.paymentMethod;
    invoice.paymentReference = input.paymentReference;
    invoice.scheduledPayDate = input.scheduledPayDate ?? todayYmd();
    invoice.paidByUserId = actor.actorUserId;
    invoice.paidAt = now;
    this.repo.persist();

    this.events.emit({
      name: 'procurement.vendor_paid',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: invoice.campusId,
      payload: {
        invoiceId: invoice.id,
        internalRef: invoice.internalRef,
        vendorName: invoice.vendorName,
        paymentMethod: input.paymentMethod,
        paymentReference: input.paymentReference,
        netPayableCents: invoice.netPayableCents,
      },
    });

    return invoice;
  }
}
