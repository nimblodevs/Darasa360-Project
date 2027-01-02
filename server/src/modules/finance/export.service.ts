import type { AuthzContext } from '../../common/types/authz-context.ts';
import { canSeeCampus, resolveFinanceActor } from './finance.policy.ts';
import type { FinanceRepository } from './finance.repository.ts';
import { fromCents, toCents } from './finance.types.ts';

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel CWE-1236) and safely RFC-4180 quotes values.
 */
function csvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export class FinanceExportService {
  constructor(private readonly repo: FinanceRepository) {}

  public *generateLedgerCsvChunks(
    ctx: AuthzContext,
    filters: { campusId?: string; academicTermId?: string }
  ): Generator<string> {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);

    yield [
      'EntryType',
      'Date',
      'Reference',
      'AdmissionNumber',
      'StudentName',
      'CampusId',
      'Status',
      'Debit',
      'Credit',
    ]
      .map(csvCell)
      .join(',') + '\n';

    for (const inv of this.repo.store.studentInvoices) {
      if (inv.schoolId !== actor.schoolId || inv.status === 'voided') continue;
      if (!canSeeCampus(actor, inv.campusId)) continue;
      if (filters.campusId && inv.campusId !== filters.campusId) continue;
      if (filters.academicTermId && inv.academicTermId !== filters.academicTermId) continue;
      const stu = studentsMap.get(inv.studentId);
      yield [
        'INVOICE',
        inv.issuedAt.slice(0, 10),
        inv.invoiceNumber,
        stu?.admissionNumber ?? '',
        stu?.fullName ?? '',
        inv.campusId,
        inv.status,
        inv.totalAmount.toFixed(2),
        '0.00',
      ]
        .map(csvCell)
        .join(',') + '\n';
    }

    for (const pay of this.repo.store.feePayments) {
      if (pay.schoolId !== actor.schoolId) continue;
      if (!canSeeCampus(actor, pay.campusId)) continue;
      if (filters.campusId && pay.campusId !== filters.campusId) continue;
      const stu = pay.studentId ? studentsMap.get(pay.studentId) : undefined;
      yield [
        'PAYMENT',
        pay.paidAt.slice(0, 10),
        pay.receiptNumber ?? pay.providerTxRef ?? pay.id,
        stu?.admissionNumber ?? pay.accountRefEntered ?? '',
        stu?.fullName ?? 'UNALLOCATED',
        pay.campusId ?? '',
        pay.status,
        '0.00',
        pay.amount.toFixed(2),
      ]
        .map(csvCell)
        .join(',') + '\n';
    }
  }

  public *generateArrearsCsvChunks(
    ctx: AuthzContext,
    filters: { campusId?: string; minBalance?: number }
  ): Generator<string> {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const minCents = filters.minBalance !== undefined ? toCents(filters.minBalance) : 1;

    const balances = new Map<string, { campusId: string; dueCents: number; oldestDueDate: string }>();
    for (const inv of this.repo.store.studentInvoices) {
      if (inv.schoolId !== actor.schoolId) continue;
      if (inv.status !== 'issued' && inv.status !== 'partially_paid') continue;
      if (!canSeeCampus(actor, inv.campusId)) continue;
      if (filters.campusId && inv.campusId !== filters.campusId) continue;
      const due = toCents(inv.totalAmount) - toCents(inv.amountPaid);
      if (due <= 0) continue;
      const cur = balances.get(inv.studentId) ?? {
        campusId: inv.campusId,
        dueCents: 0,
        oldestDueDate: inv.dueDate,
      };
      cur.dueCents += due;
      if (inv.dueDate < cur.oldestDueDate) cur.oldestDueDate = inv.dueDate;
      balances.set(inv.studentId, cur);
    }

    yield [
      'AdmissionNumber',
      'StudentName',
      'GradeLevel',
      'CampusId',
      'OldestDueDate',
      'OutstandingBalance',
      'ActiveStandingOrder',
    ]
      .map(csvCell)
      .join(',') + '\n';

    for (const [studentId, entry] of balances.entries()) {
      if (entry.dueCents < minCents) continue;
      const stu = studentsMap.get(studentId);
      yield [
        stu?.admissionNumber ?? '',
        stu?.fullName ?? '',
        stu?.gradeLevel ?? '',
        entry.campusId,
        entry.oldestDueDate,
        fromCents(entry.dueCents).toFixed(2),
        this.repo.hasActiveStandingOrder(actor.schoolId, studentId) ? 'YES' : 'NO',
      ]
        .map(csvCell)
        .join(',') + '\n';
    }
  }
}
