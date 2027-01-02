import type { AuthzContext } from '../../common/types/authz-context.ts';
import {
  assertCampusScope,
  canSeeCampus,
  resolveFinanceActor,
} from './finance.policy.ts';
import type { FinanceRepository } from './finance.repository.ts';
import { fromCents, toCents } from './finance.types.ts';

export class FinanceReportingService {
  constructor(private readonly repo: FinanceRepository) {}

  public getOverview(
    ctx: AuthzContext,
    query: { campusId?: string; academicTermId?: string }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const invoices = this.repo.store.studentInvoices.filter((inv) => {
      if (inv.schoolId !== actor.schoolId || inv.status === 'voided' || inv.status === 'draft') {
        return false;
      }
      if (!canSeeCampus(actor, inv.campusId)) return false;
      if (query.campusId && inv.campusId !== query.campusId) return false;
      if (query.academicTermId && inv.academicTermId !== query.academicTermId) return false;
      return true;
    });

    const totalBilledCents = invoices.reduce((acc, i) => acc + toCents(i.totalAmount), 0);
    const totalCollectedCents = invoices.reduce((acc, i) => acc + toCents(i.amountPaid), 0);
    const totalArrearsCents = Math.max(0, totalBilledCents - totalCollectedCents);
    const collectionRatePercent =
      totalBilledCents > 0
        ? Number(((totalCollectedCents / totalBilledCents) * 100).toFixed(2))
        : 0;

    const unallocatedPayments = this.repo.store.feePayments.filter((p) => {
      if (p.schoolId !== actor.schoolId || p.status !== 'unallocated') return false;
      if (!canSeeCampus(actor, p.campusId)) return false;
      if (query.campusId && p.campusId !== query.campusId) return false;
      return true;
    });
    const unallocatedAmountCents = unallocatedPayments.reduce(
      (acc, p) => acc + toCents(p.amount),
      0
    );

    const pendingApprovalsCount = this.repo.store.feeAdjustments.filter((a) => {
      if (a.schoolId !== actor.schoolId || a.status !== 'pending_approval') return false;
      if (!canSeeCampus(actor, a.campusId)) return false;
      if (query.campusId && a.campusId !== query.campusId) return false;
      return true;
    }).length;

    return {
      currency: this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId),
      totalInvoices: invoices.length,
      totalBilled: fromCents(totalBilledCents),
      totalCollected: fromCents(totalCollectedCents),
      totalArrears: fromCents(totalArrearsCents),
      collectionRatePercent,
      unallocatedCount: unallocatedPayments.length,
      unallocatedAmount: fromCents(unallocatedAmountCents),
      pendingApprovalsCount,
      mpesaEnabled: false,
    };
  }

  /**
   * Reconciles collections vs billed amounts per votehead to the exact cent using paymentAllocations.
   */
  public getVoteheadCollections(
    ctx: AuthzContext,
    query: { campusId?: string; academicTermId?: string }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const invoiceIds = new Set(
      this.repo.store.studentInvoices
        .filter((inv) => {
          if (inv.schoolId !== actor.schoolId || inv.status === 'voided' || inv.status === 'draft') {
            return false;
          }
          if (!canSeeCampus(actor, inv.campusId)) return false;
          if (query.campusId && inv.campusId !== query.campusId) return false;
          if (query.academicTermId && inv.academicTermId !== query.academicTermId) return false;
          return true;
        })
        .map((inv) => inv.id)
    );

    const reversedPaymentIds = new Set(
      this.repo.store.feePayments
        .filter((p) => p.schoolId === actor.schoolId && p.status === 'reversed')
        .map((p) => p.id)
    );

    const buckets = new Map<
      string,
      {
        voteheadId: string | null;
        code: string;
        name: string;
        allocationPriority: number;
        billedCents: number;
        allocatedCents: number;
      }
    >();

    const itemById = new Map<string, { voteheadId: string | null; isCarryForward: boolean }>();

    for (const item of this.repo.store.studentInvoiceItems) {
      if (item.schoolId !== actor.schoolId || !invoiceIds.has(item.invoiceId)) continue;
      itemById.set(item.id, { voteheadId: item.voteheadId, isCarryForward: item.isCarryForward });
      const key = item.isCarryForward ? '__carry_forward__' : item.voteheadId ?? '__other__';
      const vh = item.voteheadId ? this.repo.findVoteheadById(actor.schoolId, item.voteheadId) : null;
      if (!buckets.has(key)) {
        buckets.set(key, {
          voteheadId: item.isCarryForward ? null : item.voteheadId,
          code: item.isCarryForward ? 'BBF' : vh?.code ?? 'OTH',
          name: item.isCarryForward ? 'Balance Brought Forward' : vh?.name ?? 'Other',
          allocationPriority: item.isCarryForward ? 0 : vh?.allocationPriority ?? 99,
          billedCents: 0,
          allocatedCents: 0,
        });
      }
      buckets.get(key)!.billedCents += toCents(item.amount);
    }

    for (const alloc of this.repo.store.paymentAllocations) {
      if (alloc.schoolId !== actor.schoolId) continue;
      if (!invoiceIds.has(alloc.invoiceId)) continue;
      if (reversedPaymentIds.has(alloc.paymentId)) continue;
      const meta = itemById.get(alloc.invoiceItemId);
      if (!meta) continue;
      const key = meta.isCarryForward ? '__carry_forward__' : meta.voteheadId ?? '__other__';
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.allocatedCents += toCents(alloc.amountAllocated);
      }
    }

    const items = Array.from(buckets.values())
      .sort((a, b) => a.allocationPriority - b.allocationPriority)
      .map((b) => ({
        voteheadId: b.voteheadId,
        code: b.code,
        name: b.name,
        allocationPriority: b.allocationPriority,
        billedAmount: fromCents(b.billedCents),
        collectedFromPayments: fromCents(b.allocatedCents),
        outstandingAmount: fromCents(Math.max(0, b.billedCents - b.allocatedCents)),
        collectionRatePercent:
          b.billedCents > 0 ? Number(((b.allocatedCents / b.billedCents) * 100).toFixed(2)) : 0,
      }));

    return {
      currency: this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId),
      items,
      totalCollectedFromAllocations: fromCents(
        Array.from(buckets.values()).reduce((acc, b) => acc + b.allocatedCents, 0)
      ),
    };
  }

  public getArrearsReport(
    ctx: AuthzContext,
    query: {
      campusId?: string;
      gradeLevelId?: string;
      minBalance?: number;
      agingBucket?: '0-30d' | '31-60d' | '60d+';
      limit: number;
      offset: number;
    }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const targetGradeName = query.gradeLevelId
      ? this.repo
          .getDb()
          .tables.gradeLevels.find(
            (g) => g.schoolId === actor.schoolId && g.id === query.gradeLevelId && g.deletedAt === null
          )
          ?.name?.trim()
          .toLowerCase() ?? '__missing__'
      : null;
    const nowMs = Date.now();
    const minCents = query.minBalance !== undefined ? toCents(query.minBalance) : 1;

    const byStudent = new Map<
      string,
      {
        studentId: string;
        campusId: string;
        balanceCents: number;
        oldestDueDate: string;
        openInvoicesCount: number;
      }
    >();

    for (const inv of this.repo.store.studentInvoices) {
      if (inv.schoolId !== actor.schoolId) continue;
      if (inv.status !== 'issued' && inv.status !== 'partially_paid') continue;
      if (!canSeeCampus(actor, inv.campusId)) continue;
      if (query.campusId && inv.campusId !== query.campusId) continue;
      const dueCents = toCents(inv.totalAmount) - toCents(inv.amountPaid);
      if (dueCents <= 0) continue;

      const cur = byStudent.get(inv.studentId) ?? {
        studentId: inv.studentId,
        campusId: inv.campusId,
        balanceCents: 0,
        oldestDueDate: inv.dueDate,
        openInvoicesCount: 0,
      };
      cur.balanceCents += dueCents;
      if (inv.dueDate < cur.oldestDueDate) cur.oldestDueDate = inv.dueDate;
      cur.openInvoicesCount += 1;
      byStudent.set(inv.studentId, cur);
    }

    const all = Array.from(byStudent.values())
      .map((entry) => {
        const dueMs = new Date(`${entry.oldestDueDate}T00:00:00Z`).getTime();
        const daysPastDue = Math.max(0, Math.floor((nowMs - dueMs) / 86_400_000));
        const agingBucket: '0-30d' | '31-60d' | '60d+' =
          daysPastDue <= 30 ? '0-30d' : daysPastDue <= 60 ? '31-60d' : '60d+';
        const stu = studentsMap.get(entry.studentId);
        return {
          studentId: entry.studentId,
          studentName: stu?.fullName ?? 'Unknown',
          admissionNumber: stu?.admissionNumber ?? '',
          gradeLevel: stu?.gradeLevel ?? '',
          campusId: entry.campusId,
          outstandingBalance: fromCents(entry.balanceCents),
          oldestDueDate: entry.oldestDueDate,
          daysPastDue,
          agingBucket,
          openInvoicesCount: entry.openInvoicesCount,
          hasActiveStandingOrder: this.repo.hasActiveStandingOrder(actor.schoolId, entry.studentId),
        };
      })
      .filter((row) => {
        if (toCents(row.outstandingBalance) < minCents) return false;
        if (query.agingBucket && row.agingBucket !== query.agingBucket) return false;
        if (targetGradeName && row.gradeLevel.trim().toLowerCase() !== targetGradeName) return false;
        return true;
      })
      .sort((a, b) => b.outstandingBalance - a.outstandingBalance);

    const total = all.length;
    return {
      currency: this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId),
      items: all.slice(query.offset, query.offset + query.limit),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  public getEndOfDaySummary(ctx: AuthzContext, date?: string, campusId?: string) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (campusId) assertCampusScope(actor, campusId);
    const targetDate = date ?? new Date().toISOString().slice(0, 10);

    const groups = new Map<
      string,
      { campusId: string | null; method: string; status: string; count: number; totalCents: number }
    >();

    for (const p of this.repo.store.feePayments) {
      if (p.schoolId !== actor.schoolId) continue;
      if (!canSeeCampus(actor, p.campusId)) continue;
      if (campusId && p.campusId !== campusId) continue;
      if (p.paidAt.slice(0, 10) !== targetDate) continue;
      const key = `${p.campusId ?? 'school'}|${p.paymentMethod}|${p.status}`;
      const cur = groups.get(key) ?? {
        campusId: p.campusId,
        method: p.paymentMethod,
        status: p.status,
        count: 0,
        totalCents: 0,
      };
      cur.count += 1;
      cur.totalCents += toCents(p.amount);
      groups.set(key, cur);
    }

    return {
      date: targetDate,
      currency: this.repo.getSchoolCurrency(actor.schoolId, actor.organizationId),
      groups: Array.from(groups.values()).map((g) => ({
        campusId: g.campusId,
        method: g.method,
        status: g.status,
        count: g.count,
        totalAmount: fromCents(g.totalCents),
      })),
    };
  }

  public listAuditLogs(
    ctx: AuthzContext,
    query: { campusId?: string; action?: string; entityType?: string; limit: number; offset: number }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const filtered = this.repo.store.financeAuditLogs
      .filter((log) => {
        if (log.schoolId !== actor.schoolId) return false;
        if (!canSeeCampus(actor, log.campusId)) return false;
        if (query.campusId && log.campusId !== query.campusId) return false;
        if (query.action && log.action !== query.action) return false;
        if (query.entityType && log.entityType !== query.entityType) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      items: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
    };
  }
}
