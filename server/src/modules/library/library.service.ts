import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import { buildBarcodeLabelsPdf, buildTextbookIssuanceSheetPdf } from './library-pdf.ts';
import type { LibraryRepository } from './library.repository.ts';
import type {
  LibraryBorrowPolicyRecord,
  LibraryBorrowerType,
  LibraryCategory,
  LibraryClearanceStatus,
  LibraryCopyCondition,
  LibraryCopyRecord,
  LibraryCopyWithTitle,
  LibraryCurriculum,
  LibraryLoanRecord,
  LibraryLoanStatus,
  LibraryLoanType,
  LibraryReservationRecord,
  LibraryTitleRecord,
  LibraryTitleWithCounts,
} from './library.types.ts';

export interface LibraryActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysYmd(baseYmd: string, days: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  return Math.round(
    (Date.UTC(ty, (tm || 1) - 1, td || 1) - Date.UTC(fy, (fm || 1) - 1, fd || 1)) / 86_400_000
  );
}

const DEFAULT_POLICIES: Record<
  LibraryBorrowerType,
  Omit<LibraryBorrowPolicyRecord, 'id' | 'schoolId' | 'updatedAt'>
> = {
  STUDENT: {
    borrowerType: 'STUDENT',
    maxActiveLoans: 3,
    loanDurationDays: 14,
    maxRenewals: 1,
    gracePeriodDays: 2,
    dailyOverdueFineCents: 2000, // KES 20/day
    maxFineCents: 50000, // KES 500 cap
  },
  TEACHER: {
    borrowerType: 'TEACHER',
    maxActiveLoans: 8,
    loanDurationDays: 30,
    maxRenewals: 2,
    gracePeriodDays: 5,
    dailyOverdueFineCents: 0,
    maxFineCents: 0,
  },
  NON_TEACHING_STAFF: {
    borrowerType: 'NON_TEACHING_STAFF',
    maxActiveLoans: 4,
    loanDurationDays: 21,
    maxRenewals: 1,
    gracePeriodDays: 3,
    dailyOverdueFineCents: 1000,
    maxFineCents: 30000,
  },
};

export class LibraryService {
  constructor(
    private readonly repo: LibraryRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public registerEventListeners(): void {
    this.events.on('hr.exit_clearance_requested', (event) => {
      if (!event.schoolId) return;
      const staffId = String(event.payload?.staffId ?? '');
      if (!staffId) return;
      const status = this.getStaffClearanceStatus(event.schoolId, staffId);
      if (!status.isCleared) {
        this.events.emit({
          name: 'library.book_overdue',
          occurredAt: new Date().toISOString(),
          requestId: event.requestId,
          actorUserId: event.actorUserId,
          organizationId: event.organizationId,
          schoolId: event.schoolId,
          campusId: event.campusId,
          payload: {
            source: 'hr.exit_clearance_requested',
            staffId,
            activeLoansCount: status.activeLoansCount,
            outstandingFineCents: status.outstandingFineCents,
          },
        });
      }
    });
  }

  private resolveDefaultCampusId(schoolId: string, provided?: string): string {
    if (provided) return provided;
    const campus = this.repo
      .getDb()
      .tables.campuses.find((c) => c.schoolId === schoolId && c.deletedAt === null);
    if (!campus) throw new ApiError(400, 'CAMPUS_REQUIRED', 'A valid campus is required.');
    return campus.id;
  }

  private assertCampus(allowedCampusIds: string[] | null, campusId: string): void {
    if (allowedCampusIds !== null && !allowedCampusIds.includes(campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus.');
    }
  }

  private resolveSchoolName(schoolId: string): string {
    return (
      this.repo.getDb().tables.schools.find((s) => s.id === schoolId)?.name ?? 'Darasa360 School'
    );
  }

  private nextSequence(schoolId: string, prefix: string): string {
    const existing = this.repo.store.copies.filter((c) => c.schoolId === schoolId).length;
    const year = new Date().getUTCFullYear();
    return `${prefix}-${year}-${String(existing + 1).padStart(4, '0')}`;
  }

  private resolveBorrower(
    schoolId: string,
    borrowerType: LibraryBorrowerType,
    borrowerId: string
  ): { name: string; identifier: string; campusId: string } {
    const db = this.repo.getDb();
    if (borrowerType === 'STUDENT') {
      const s = db.tables.students.find((st) => st.id === borrowerId && st.schoolId === schoolId);
      if (!s) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
      return {
        name: `${s.firstName} ${s.lastName}`.trim(),
        identifier: s.admissionNumber,
        campusId: s.campusId ?? this.resolveDefaultCampusId(schoolId),
      };
    }
    const staff = db.tables.staffProfiles.find(
      (st) => st.id === borrowerId && st.schoolId === schoolId
    );
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff member not found in this school.');
    return {
      name: staff.fullName,
      identifier: staff.staffNumber ?? staff.id.slice(0, 8).toUpperCase(),
      campusId: staff.campusId ?? this.resolveDefaultCampusId(schoolId),
    };
  }

  // ---- Borrow Policies ----
  public listPolicies(schoolId: string): LibraryBorrowPolicyRecord[] {
    const existing = this.repo.store.policies.filter((p) => p.schoolId === schoolId);
    const now = new Date().toISOString();
    return (['STUDENT', 'TEACHER', 'NON_TEACHING_STAFF'] as LibraryBorrowerType[]).map((bt) => {
      const found = existing.find((p) => p.borrowerType === bt);
      if (found) return found;
      return {
        id: `default-${schoolId}-${bt}`,
        schoolId,
        ...DEFAULT_POLICIES[bt],
        updatedAt: now,
      };
    });
  }

  public getPolicyForType(schoolId: string, borrowerType: LibraryBorrowerType): LibraryBorrowPolicyRecord {
    return this.listPolicies(schoolId).find((p) => p.borrowerType === borrowerType)!;
  }

  public updatePolicies(
    actor: LibraryActorMeta,
    items: Array<Omit<LibraryBorrowPolicyRecord, 'id' | 'schoolId' | 'updatedAt'>>
  ): LibraryBorrowPolicyRecord[] {
    const now = new Date().toISOString();
    for (const item of items) {
      const idx = this.repo.store.policies.findIndex(
        (p) => p.schoolId === actor.schoolId && p.borrowerType === item.borrowerType
      );
      if (idx === -1) {
        this.repo.store.policies.push({
          id: generateUuid(),
          schoolId: actor.schoolId,
          ...item,
          updatedAt: now,
        });
      } else {
        this.repo.store.policies[idx] = {
          ...this.repo.store.policies[idx],
          ...item,
          updatedAt: now,
        };
      }
    }
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: null,
      actorUserId: actor.actorUserId,
      action: 'library.policies_updated',
      entityType: 'library_borrow_policy',
      entityId: actor.schoolId,
      metadata: { updatedCount: items.length },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return this.listPolicies(actor.schoolId);
  }

  // ---- Catalog Titles & Copies ----
  public listTitles(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { search?: string; category?: string; subject?: string; gradeLevel?: string; curriculum?: string }
  ): LibraryTitleWithCounts[] {
    const q = filters?.search?.trim().toLowerCase() ?? '';
    const titles = this.repo.store.titles.filter((t) => {
      if (t.schoolId !== schoolId) return false;
      if (allowedCampusIds !== null && !allowedCampusIds.includes(t.campusId)) return false;
      if (filters?.category && t.category !== filters.category) return false;
      if (filters?.curriculum && t.curriculum !== filters.curriculum) return false;
      if (filters?.subject && (t.subject ?? '').toLowerCase() !== filters.subject.toLowerCase()) return false;
      if (filters?.gradeLevel && (t.gradeLevel ?? '').toLowerCase() !== filters.gradeLevel.toLowerCase()) return false;
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.author.toLowerCase().includes(q) &&
        !(t.isbn ?? '').toLowerCase().includes(q) &&
        !(t.subject ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return titles
      .map((t) => {
        const copies = this.repo.store.copies.filter((c) => c.titleId === t.id && c.schoolId === schoolId);
        return {
          ...t,
          totalCopies: copies.length,
          availableCopies: copies.filter((c) => c.status === 'AVAILABLE').length,
          issuedCopies: copies.filter((c) => c.status === 'ISSUED').length,
          reservedCopies: copies.filter((c) => c.status === 'RESERVED').length,
          lostCopies: copies.filter((c) => c.status === 'LOST' || c.status === 'WRITTEN_OFF').length,
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  public createTitle(
    actor: LibraryActorMeta,
    input: {
      campusId?: string;
      title: string;
      author: string;
      publisher?: string | null;
      isbn?: string | null;
      category: LibraryCategory;
      curriculum: LibraryCurriculum;
      subject?: string | null;
      gradeLevel?: string | null;
      edition?: string | null;
      replacementCostCents: number;
      shelfLocation?: string | null;
      description?: string | null;
      initialCopies?: number;
    }
  ): { title: LibraryTitleWithCounts; createdCopies: LibraryCopyRecord[] } {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const now = new Date().toISOString();

    const record: LibraryTitleRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      title: input.title,
      author: input.author,
      publisher: input.publisher ?? null,
      isbn: input.isbn ?? null,
      category: input.category,
      curriculum: input.curriculum,
      subject: input.subject ?? null,
      gradeLevel: input.gradeLevel ?? null,
      edition: input.edition ?? null,
      replacementCostCents: input.replacementCostCents,
      shelfLocation: input.shelfLocation ?? null,
      description: input.description ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.titles.push(record);

    const createdCopies: LibraryCopyRecord[] = [];
    const copyCount = input.initialCopies ?? 0;
    for (let i = 0; i < copyCount; i += 1) {
      const accession = this.nextSequence(actor.schoolId, 'LIB');
      const copy: LibraryCopyRecord = {
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId,
        titleId: record.id,
        accessionNumber: accession,
        barcode: `D360${String(Math.floor(10000000 + Math.random() * 89999999))}`,
        condition: 'NEW',
        status: 'AVAILABLE',
        acquiredAt: todayYmd(),
        notes: null,
        createdAt: now,
        updatedAt: now,
      };
      this.repo.store.copies.push(copy);
      createdCopies.push(copy);
    }

    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      actorUserId: actor.actorUserId,
      action: 'library.title_created',
      entityType: 'library_title',
      entityId: record.id,
      metadata: { title: record.title, initialCopies: createdCopies.length },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    return {
      title: {
        ...record,
        totalCopies: createdCopies.length,
        availableCopies: createdCopies.length,
        issuedCopies: 0,
        reservedCopies: 0,
        lostCopies: 0,
      },
      createdCopies,
    };
  }

  public addCopies(
    actor: LibraryActorMeta,
    titleId: string,
    input: {
      campusId?: string;
      count: number;
      accessionPrefix?: string;
      condition: LibraryCopyCondition;
      acquiredAt?: string;
      notes?: string | null;
    }
  ): LibraryCopyRecord[] {
    const title = this.repo.store.titles.find(
      (t) => t.id === titleId && t.schoolId === actor.schoolId
    );
    if (!title) throw new ApiError(404, 'TITLE_NOT_FOUND', 'Library title not found.');
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId ?? title.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);

    const prefix = (input.accessionPrefix || 'LIB').toUpperCase();
    const now = new Date().toISOString();
    const created: LibraryCopyRecord[] = [];
    for (let i = 0; i < input.count; i += 1) {
      let accession = this.nextSequence(actor.schoolId, prefix);
      let guard = 0;
      while (
        this.repo.store.copies.some(
          (c) => c.schoolId === actor.schoolId && c.accessionNumber === accession
        ) &&
        guard < 20
      ) {
        accession = `${prefix}-${new Date().getUTCFullYear()}-${String(
          this.repo.store.copies.length + guard + 2
        ).padStart(4, '0')}`;
        guard += 1;
      }
      const copy: LibraryCopyRecord = {
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId,
        titleId: title.id,
        accessionNumber: accession,
        barcode: `D360${String(Math.floor(10000000 + Math.random() * 89999999))}`,
        condition: input.condition,
        status: 'AVAILABLE',
        acquiredAt: input.acquiredAt ?? todayYmd(),
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.repo.store.copies.push(copy);
      created.push(copy);
    }
    this.repo.persist();
    return created;
  }

  public listCopies(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { titleId?: string; status?: string; search?: string }
  ): LibraryCopyWithTitle[] {
    const q = filters?.search?.trim().toLowerCase() ?? '';
    return this.repo.store.copies
      .filter((c) => {
        if (c.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(c.campusId)) return false;
        if (filters?.titleId && c.titleId !== filters.titleId) return false;
        if (filters?.status && c.status !== filters.status) return false;
        if (
          q &&
          !c.accessionNumber.toLowerCase().includes(q) &&
          !c.barcode.toLowerCase().includes(q)
        ) {
          const title = this.repo.store.titles.find((t) => t.id === c.titleId);
          if (!title || !title.title.toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .map((c) => {
        const title = this.repo.store.titles.find((t) => t.id === c.titleId);
        return {
          ...c,
          title: title?.title ?? 'Unknown Title',
          author: title?.author ?? 'Unknown',
          category: title?.category ?? 'TEXTBOOK',
          subject: title?.subject ?? null,
          gradeLevel: title?.gradeLevel ?? null,
          replacementCostCents: title?.replacementCostCents ?? 0,
          shelfLocation: title?.shelfLocation ?? null,
        };
      })
      .sort((a, b) => a.accessionNumber.localeCompare(b.accessionNumber));
  }

  public generateBarcodeLabelsPdf(schoolId: string, copyIds: string[]): Buffer {
    const copies = this.listCopies(schoolId, null).filter((c) => copyIds.includes(c.id));
    if (copies.length === 0) {
      throw new ApiError(404, 'COPIES_NOT_FOUND', 'No matching library copies found.');
    }
    return buildBarcodeLabelsPdf(this.resolveSchoolName(schoolId), copies);
  }

  // ---- Circulation ----
  private refreshOverdueStatuses(schoolId: string): void {
    const today = todayYmd();
    let changed = false;
    for (const loan of this.repo.store.loans) {
      if (loan.schoolId === schoolId && loan.status === 'ACTIVE' && loan.dueDate < today) {
        loan.status = 'OVERDUE';
        loan.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) this.repo.persist();
  }

  public listLoans(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { status?: string; borrowerId?: string; loanType?: string }
  ): LibraryLoanRecord[] {
    this.refreshOverdueStatuses(schoolId);
    return this.repo.store.loans
      .filter((l) => {
        if (l.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(l.campusId)) return false;
        if (filters?.status && l.status !== filters.status) return false;
        if (filters?.borrowerId && l.borrowerId !== filters.borrowerId) return false;
        if (filters?.loanType && l.loanType !== filters.loanType) return false;
        return true;
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  }

  public issueLoan(
    actor: LibraryActorMeta,
    input: {
      copyId?: string;
      barcode?: string;
      borrowerType: LibraryBorrowerType;
      borrowerId: string;
      loanType: LibraryLoanType;
      academicTermId?: string | null;
      classSectionId?: string | null;
      dueDate?: string;
      notes?: string | null;
    }
  ): LibraryLoanRecord {
    const copy = this.repo.store.copies.find(
      (c) =>
        c.schoolId === actor.schoolId &&
        ((input.copyId && c.id === input.copyId) ||
          (input.barcode &&
            (c.barcode.toLowerCase() === input.barcode.trim().toLowerCase() ||
              c.accessionNumber.toLowerCase() === input.barcode.trim().toLowerCase())))
    );
    if (!copy) throw new ApiError(404, 'COPY_NOT_FOUND', 'Library copy not found.');
    this.assertCampus(actor.allowedCampusIds, copy.campusId);

    const activeReservation = this.repo.store.reservations.find(
      (r) =>
        r.schoolId === actor.schoolId &&
        r.reservedCopyId === copy.id &&
        r.status === 'READY_FOR_PICKUP'
    );
    if (copy.status === 'RESERVED' && activeReservation && activeReservation.borrowerId !== input.borrowerId) {
      throw new ApiError(
        409,
        'COPY_RESERVED',
        `This copy is currently held for ${activeReservation.borrowerName}.`
      );
    }
    if (copy.status !== 'AVAILABLE' && copy.status !== 'RESERVED') {
      throw new ApiError(409, 'COPY_UNAVAILABLE', `Copy is currently ${copy.status}.`);
    }

    const policy = this.getPolicyForType(actor.schoolId, input.borrowerType);
    const currentActive = this.repo.store.loans.filter(
      (l) =>
        l.schoolId === actor.schoolId &&
        l.borrowerId === input.borrowerId &&
        (l.status === 'ACTIVE' || l.status === 'OVERDUE')
    ).length;

    if (input.loanType === 'GENERAL' && currentActive >= policy.maxActiveLoans) {
      throw new ApiError(
        409,
        'LOAN_LIMIT_REACHED',
        `Borrower has reached the maximum of ${policy.maxActiveLoans} active loans.`
      );
    }

    const borrower = this.resolveBorrower(actor.schoolId, input.borrowerType, input.borrowerId);
    const title = this.repo.store.titles.find((t) => t.id === copy.titleId);
    const now = new Date().toISOString();
    const dueDate = input.dueDate ?? addDaysYmd(todayYmd(), policy.loanDurationDays);

    const loan: LibraryLoanRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: copy.campusId,
      copyId: copy.id,
      titleId: copy.titleId,
      titleName: title?.title ?? 'Unknown Title',
      accessionNumber: copy.accessionNumber,
      barcode: copy.barcode,
      borrowerType: input.borrowerType,
      borrowerId: input.borrowerId,
      borrowerName: borrower.name,
      borrowerIdentifier: borrower.identifier,
      loanType: input.loanType,
      academicTermId: input.academicTermId ?? null,
      classSectionId: input.classSectionId ?? null,
      issuedAt: now,
      dueDate,
      returnedAt: null,
      renewalsCount: 0,
      status: 'ACTIVE',
      conditionOut: copy.condition,
      conditionIn: null,
      fineAssessedCents: 0,
      fineWaivedCents: 0,
      fineWaivedReason: null,
      fineWaivedByUserId: null,
      issuedByUserId: actor.actorUserId,
      returnedByUserId: null,
      notes: input.notes ?? null,
      createdAt: now,
      updatedAt: now,
    };

    copy.status = 'ISSUED';
    copy.updatedAt = now;
    if (activeReservation && activeReservation.borrowerId === input.borrowerId) {
      activeReservation.status = 'FULFILLED';
      activeReservation.updatedAt = now;
    }

    this.repo.store.loans.push(loan);
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: copy.campusId,
      actorUserId: actor.actorUserId,
      action: 'library.loan_issued',
      entityType: 'library_loan',
      entityId: loan.id,
      metadata: {
        accessionNumber: copy.accessionNumber,
        borrowerType: loan.borrowerType,
        borrowerId: loan.borrowerId,
        loanType: loan.loanType,
      },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return loan;
  }

  public scanReturn(
    actor: LibraryActorMeta,
    input: { barcodeOrAccession: string; conditionIn: LibraryCopyCondition; notes?: string | null }
  ): { loan: LibraryLoanRecord; copy: LibraryCopyRecord; heldForReservation: LibraryReservationRecord | null } {
    const code = input.barcodeOrAccession.trim().toLowerCase();
    const copy = this.repo.store.copies.find(
      (c) =>
        c.schoolId === actor.schoolId &&
        (c.barcode.toLowerCase() === code || c.accessionNumber.toLowerCase() === code)
    );
    if (!copy) throw new ApiError(404, 'COPY_NOT_FOUND', 'No copy matched that barcode or accession number.');
    this.assertCampus(actor.allowedCampusIds, copy.campusId);

    const loan = this.repo.store.loans.find(
      (l) =>
        l.schoolId === actor.schoolId &&
        l.copyId === copy.id &&
        (l.status === 'ACTIVE' || l.status === 'OVERDUE')
    );
    if (!loan) {
      throw new ApiError(404, 'ACTIVE_LOAN_NOT_FOUND', 'This copy does not have an active loan.');
    }

    const now = new Date().toISOString();
    const today = todayYmd();
    const policy = this.getPolicyForType(actor.schoolId, loan.borrowerType);
    const overdueDays = daysBetweenYmd(loan.dueDate, today) - policy.gracePeriodDays;
    let fineCents = 0;
    if (overdueDays > 0 && policy.dailyOverdueFineCents > 0) {
      fineCents = overdueDays * policy.dailyOverdueFineCents;
      if (policy.maxFineCents > 0 && fineCents > policy.maxFineCents) {
        fineCents = policy.maxFineCents;
      }
    }

    loan.status = 'RETURNED';
    loan.returnedAt = now;
    loan.returnedByUserId = actor.actorUserId;
    loan.conditionIn = input.conditionIn;
    loan.fineAssessedCents = fineCents;
    if (input.notes) loan.notes = input.notes;
    loan.updatedAt = now;

    copy.condition = input.conditionIn;
    copy.updatedAt = now;

    // Check FIFO reservation queue
    const waiting = this.repo.store.reservations
      .filter(
        (r) =>
          r.schoolId === actor.schoolId && r.titleId === copy.titleId && r.status === 'WAITING'
      )
      .sort((a, b) => a.queuePosition - b.queuePosition || a.createdAt.localeCompare(b.createdAt));

    let heldForReservation: LibraryReservationRecord | null = null;
    if (waiting.length > 0 && input.conditionIn !== 'DAMAGED') {
      const nextRes = waiting[0];
      nextRes.status = 'READY_FOR_PICKUP';
      nextRes.reservedCopyId = copy.id;
      nextRes.reservedAccessionNumber = copy.accessionNumber;
      nextRes.holdExpiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
      nextRes.updatedAt = now;
      copy.status = 'RESERVED';
      heldForReservation = nextRes;
    } else {
      copy.status = input.conditionIn === 'DAMAGED' ? 'MAINTENANCE' : 'AVAILABLE';
    }

    this.repo.persist();

    if (fineCents > 0) {
      if (loan.borrowerType === 'STUDENT') {
        this.events.emit({
          name: 'library.fine_assessed',
          occurredAt: now,
          requestId: actor.requestId,
          actorUserId: actor.actorUserId,
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: copy.campusId,
          payload: {
            loanId: loan.id,
            studentId: loan.borrowerId,
            titleName: loan.titleName,
            accessionNumber: loan.accessionNumber,
            reason: `Overdue library fine (${overdueDays} days late)`,
            amountCents: fineCents,
          },
        });
      } else {
        this.events.emit({
          name: 'library.staff_recovery_requested',
          occurredAt: now,
          requestId: actor.requestId,
          actorUserId: actor.actorUserId,
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: copy.campusId,
          payload: {
            loanId: loan.id,
            staffId: loan.borrowerId,
            titleName: loan.titleName,
            accessionNumber: loan.accessionNumber,
            reason: `Overdue library fine (${overdueDays} days late)`,
            amountCents: fineCents,
          },
        });
      }
    }

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: copy.campusId,
      actorUserId: actor.actorUserId,
      action: 'library.loan_returned',
      entityType: 'library_loan',
      entityId: loan.id,
      metadata: {
        accessionNumber: copy.accessionNumber,
        conditionIn: input.conditionIn,
        fineCents,
        heldForReservationId: heldForReservation?.id ?? null,
      },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    return { loan, copy, heldForReservation };
  }

  public renewLoan(actor: LibraryActorMeta, loanId: string): LibraryLoanRecord {
    const loan = this.repo.store.loans.find(
      (l) => l.id === loanId && l.schoolId === actor.schoolId
    );
    if (!loan) throw new ApiError(404, 'LOAN_NOT_FOUND', 'Loan record not found.');
    this.assertCampus(actor.allowedCampusIds, loan.campusId);
    if (loan.status !== 'ACTIVE' && loan.status !== 'OVERDUE') {
      throw new ApiError(409, 'INVALID_LOAN_STATUS', 'Only active or overdue loans can be renewed.');
    }
    const policy = this.getPolicyForType(actor.schoolId, loan.borrowerType);
    if (loan.renewalsCount >= policy.maxRenewals) {
      throw new ApiError(409, 'MAX_RENEWALS', `Maximum of ${policy.maxRenewals} renewal(s) reached.`);
    }
    const hasWaiters = this.repo.store.reservations.some(
      (r) => r.schoolId === actor.schoolId && r.titleId === loan.titleId && r.status === 'WAITING'
    );
    if (hasWaiters) {
      throw new ApiError(409, 'TITLE_RESERVED', 'Cannot renew because another borrower is waiting for this title.');
    }
    loan.dueDate = addDaysYmd(loan.dueDate > todayYmd() ? loan.dueDate : todayYmd(), policy.loanDurationDays);
    loan.renewalsCount += 1;
    loan.status = 'ACTIVE';
    loan.updatedAt = new Date().toISOString();
    this.repo.persist();
    return loan;
  }

  public markLost(
    actor: LibraryActorMeta,
    loanId: string,
    notes?: string | null
  ): LibraryLoanRecord {
    const loan = this.repo.store.loans.find(
      (l) => l.id === loanId && l.schoolId === actor.schoolId
    );
    if (!loan) throw new ApiError(404, 'LOAN_NOT_FOUND', 'Loan record not found.');
    this.assertCampus(actor.allowedCampusIds, loan.campusId);
    if (loan.status === 'RETURNED' || loan.status === 'LOST') {
      throw new ApiError(409, 'INVALID_LOAN_STATUS', `Loan is already ${loan.status}.`);
    }

    const title = this.repo.store.titles.find((t) => t.id === loan.titleId);
    const copy = this.repo.store.copies.find((c) => c.id === loan.copyId);
    const replacementCents = title?.replacementCostCents ?? 150000;
    const now = new Date().toISOString();

    loan.status = 'LOST';
    loan.fineAssessedCents = replacementCents;
    if (notes) loan.notes = notes;
    loan.updatedAt = now;

    if (copy) {
      copy.status = 'LOST';
      copy.condition = 'LOST';
      copy.updatedAt = now;
    }

    this.repo.persist();

    if (loan.borrowerType === 'STUDENT') {
      this.events.emit({
        name: 'library.fine_assessed',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: loan.campusId,
        payload: {
          loanId: loan.id,
          studentId: loan.borrowerId,
          titleName: loan.titleName,
          accessionNumber: loan.accessionNumber,
          reason: `Lost book replacement — ${loan.titleName} (${loan.accessionNumber})`,
          amountCents: replacementCents,
        },
      });
    } else {
      this.events.emit({
        name: 'library.staff_recovery_requested',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: loan.campusId,
        payload: {
          loanId: loan.id,
          staffId: loan.borrowerId,
          titleName: loan.titleName,
          accessionNumber: loan.accessionNumber,
          reason: `Lost book replacement — ${loan.titleName} (${loan.accessionNumber})`,
          amountCents: replacementCents,
        },
      });
    }

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: loan.campusId,
      actorUserId: actor.actorUserId,
      action: 'library.book_marked_lost',
      entityType: 'library_loan',
      entityId: loan.id,
      metadata: { accessionNumber: loan.accessionNumber, replacementCents },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return loan;
  }

  public waiveFine(
    actor: LibraryActorMeta,
    loanId: string,
    input: { amountCents?: number; reason: string }
  ): LibraryLoanRecord {
    const loan = this.repo.store.loans.find(
      (l) => l.id === loanId && l.schoolId === actor.schoolId
    );
    if (!loan) throw new ApiError(404, 'LOAN_NOT_FOUND', 'Loan record not found.');
    this.assertCampus(actor.allowedCampusIds, loan.campusId);

    const remaining = Math.max(0, loan.fineAssessedCents - loan.fineWaivedCents);
    if (remaining <= 0) {
      throw new ApiError(409, 'NO_FINE_DUE', 'This loan has no outstanding fine to waive.');
    }
    const waiveAmount = Math.min(remaining, input.amountCents ?? remaining);
    loan.fineWaivedCents += waiveAmount;
    loan.fineWaivedReason = input.reason;
    loan.fineWaivedByUserId = actor.actorUserId;
    loan.updatedAt = new Date().toISOString();
    this.repo.persist();

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: loan.campusId,
      actorUserId: actor.actorUserId,
      action: 'library.fine_waived',
      entityType: 'library_loan',
      entityId: loan.id,
      metadata: { waiveAmount, reason: input.reason },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return loan;
  }

  // ---- Bulk Termly Textbooks ----
  public bulkIssueTextbooks(
    actor: LibraryActorMeta,
    input: {
      classSectionId: string;
      titleId: string;
      academicTermId?: string | null;
      dueDate: string;
      studentIds?: string[];
    }
  ): { issued: LibraryLoanRecord[]; skippedAlreadyHolding: number; shortfall: number } {
    const db = this.repo.getDb();
    const title = this.repo.store.titles.find(
      (t) => t.id === input.titleId && t.schoolId === actor.schoolId
    );
    if (!title) throw new ApiError(404, 'TITLE_NOT_FOUND', 'Textbook title not found.');

    const targetStudents = input.studentIds?.length
      ? db.tables.students.filter(
          (s) => s.schoolId === actor.schoolId && input.studentIds!.includes(s.id)
        )
      : db.tables.students
          .filter((s) => s.schoolId === actor.schoolId && s.status === 'ACTIVE')
          .filter((s) => {
            const placements = db.tables.placements?.filter((p) => p.studentId === s.id) ?? [];
            return placements.some((p) => p.classId === input.classSectionId);
          });

    const fallbackStudents =
      targetStudents.length > 0
        ? targetStudents
        : db.tables.students
            .filter((s) => s.schoolId === actor.schoolId && s.status === 'ACTIVE')
            .slice(0, 8);

    const availableCopies = this.repo.store.copies.filter(
      (c) => c.schoolId === actor.schoolId && c.titleId === input.titleId && c.status === 'AVAILABLE'
    );

    const issued: LibraryLoanRecord[] = [];
    let skippedAlreadyHolding = 0;
    let shortfall = 0;
    let copyIdx = 0;

    for (const student of fallbackStudents) {
      const alreadyHas = this.repo.store.loans.some(
        (l) =>
          l.schoolId === actor.schoolId &&
          l.titleId === input.titleId &&
          l.borrowerId === student.id &&
          (l.status === 'ACTIVE' || l.status === 'OVERDUE')
      );
      if (alreadyHas) {
        skippedAlreadyHolding += 1;
        continue;
      }
      if (copyIdx >= availableCopies.length) {
        shortfall += 1;
        continue;
      }
      const copy = availableCopies[copyIdx++];
      const loan = this.issueLoan(actor, {
        copyId: copy.id,
        borrowerType: 'STUDENT',
        borrowerId: student.id,
        loanType: 'TERMLY_TEXTBOOK',
        academicTermId: input.academicTermId ?? null,
        classSectionId: input.classSectionId,
        dueDate: input.dueDate,
      });
      issued.push(loan);
    }

    return { issued, skippedAlreadyHolding, shortfall };
  }

  public getClassTextbookSummary(schoolId: string, classSectionId: string) {
    const loans = this.repo.store.loans.filter(
      (l) =>
        l.schoolId === schoolId &&
        l.loanType === 'TERMLY_TEXTBOOK' &&
        l.classSectionId === classSectionId
    );
    const active = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
    const returned = loans.filter((l) => l.status === 'RETURNED');
    const lost = loans.filter((l) => l.status === 'LOST');
    return {
      classSectionId,
      totalIssued: loans.length,
      activeCount: active.length,
      returnedCount: returned.length,
      lostCount: lost.length,
      loans,
    };
  }

  public generateIssuanceSheetPdf(
    schoolId: string,
    classSectionId: string,
    titleId?: string
  ): Buffer {
    const db = this.repo.getDb();
    const cls = db.tables.classes.find((c) => c.id === classSectionId);
    const className = cls?.name ?? classSectionId;
    const loans = this.repo.store.loans.filter(
      (l) =>
        l.schoolId === schoolId &&
        l.loanType === 'TERMLY_TEXTBOOK' &&
        l.classSectionId === classSectionId &&
        (!titleId || l.titleId === titleId)
    );
    const titleLabel = titleId
      ? this.repo.store.titles.find((t) => t.id === titleId)?.title ?? 'Selected Title'
      : 'All Termly Textbooks';
    return buildTextbookIssuanceSheetPdf(
      {
        schoolName: this.resolveSchoolName(schoolId),
        className,
        titleLabel,
        generatedAt: todayYmd(),
      },
      loans
    );
  }

  // ---- Reservations ----
  public listReservations(
    schoolId: string,
    allowedCampusIds: string[] | null
  ): LibraryReservationRecord[] {
    return this.repo.store.reservations
      .filter((r) => {
        if (r.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(r.campusId)) return false;
        return true;
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  public createReservation(
    actor: LibraryActorMeta,
    input: { titleId: string; borrowerType: LibraryBorrowerType; borrowerId: string }
  ): LibraryReservationRecord {
    const title = this.repo.store.titles.find(
      (t) => t.id === input.titleId && t.schoolId === actor.schoolId
    );
    if (!title) throw new ApiError(404, 'TITLE_NOT_FOUND', 'Library title not found.');
    const borrower = this.resolveBorrower(actor.schoolId, input.borrowerType, input.borrowerId);

    const existing = this.repo.store.reservations.find(
      (r) =>
        r.schoolId === actor.schoolId &&
        r.titleId === input.titleId &&
        r.borrowerId === input.borrowerId &&
        (r.status === 'WAITING' || r.status === 'READY_FOR_PICKUP')
    );
    if (existing) {
      throw new ApiError(409, 'RESERVATION_EXISTS', 'Borrower already has an active reservation for this title.');
    }

    const queueLen = this.repo.store.reservations.filter(
      (r) => r.schoolId === actor.schoolId && r.titleId === input.titleId && r.status === 'WAITING'
    ).length;

    const now = new Date().toISOString();
    const record: LibraryReservationRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: title.campusId,
      titleId: title.id,
      titleName: title.title,
      borrowerType: input.borrowerType,
      borrowerId: input.borrowerId,
      borrowerName: borrower.name,
      status: 'WAITING',
      queuePosition: queueLen + 1,
      reservedCopyId: null,
      reservedAccessionNumber: null,
      holdExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.reservations.push(record);
    this.repo.persist();
    return record;
  }

  public cancelReservation(actor: LibraryActorMeta, reservationId: string): LibraryReservationRecord {
    const res = this.repo.store.reservations.find(
      (r) => r.id === reservationId && r.schoolId === actor.schoolId
    );
    if (!res) throw new ApiError(404, 'RESERVATION_NOT_FOUND', 'Reservation not found.');
    res.status = 'CANCELLED';
    res.updatedAt = new Date().toISOString();
    if (res.reservedCopyId) {
      const copy = this.repo.store.copies.find((c) => c.id === res.reservedCopyId);
      if (copy && copy.status === 'RESERVED') {
        copy.status = 'AVAILABLE';
        copy.updatedAt = res.updatedAt;
      }
    }
    this.repo.persist();
    return res;
  }

  // ---- Clearance Hooks ----
  private computeClearance(
    schoolId: string,
    kind: 'STUDENT' | 'STAFF',
    borrowerId: string
  ): LibraryClearanceStatus {
    this.refreshOverdueStatuses(schoolId);
    const loans = this.repo.store.loans.filter((l) => {
      if (l.schoolId !== schoolId || l.borrowerId !== borrowerId) return false;
      if (kind === 'STUDENT') return l.borrowerType === 'STUDENT';
      return l.borrowerType !== 'STUDENT';
    });

    const active = loans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
    const overdue = loans.filter((l) => l.status === 'OVERDUE');
    const lost = loans.filter((l) => l.status === 'LOST');
    const outstandingFineCents = loans.reduce(
      (sum, l) => sum + Math.max(0, l.fineAssessedCents - l.fineWaivedCents),
      0
    );

    const blocking = loans.filter(
      (l) =>
        l.status === 'ACTIVE' ||
        l.status === 'OVERDUE' ||
        l.status === 'LOST' ||
        Math.max(0, l.fineAssessedCents - l.fineWaivedCents) > 0
    );

    return {
      borrowerType: kind,
      borrowerId,
      isCleared: blocking.length === 0,
      activeLoansCount: active.length,
      overdueLoansCount: overdue.length,
      lostLoansCount: lost.length,
      outstandingFineCents,
      items: blocking.map((l) => ({
        loanId: l.id,
        titleName: l.titleName,
        accessionNumber: l.accessionNumber,
        status: l.status as LibraryLoanStatus,
        dueDate: l.dueDate,
        outstandingFineCents: Math.max(0, l.fineAssessedCents - l.fineWaivedCents),
      })),
    };
  }

  public getStudentClearanceStatus(schoolId: string, studentId: string): LibraryClearanceStatus {
    return this.computeClearance(schoolId, 'STUDENT', studentId);
  }

  public getStaffClearanceStatus(schoolId: string, staffId: string): LibraryClearanceStatus {
    return this.computeClearance(schoolId, 'STAFF', staffId);
  }

  public getSelfLibrarySummary(schoolId: string, userId: string) {
    const db = this.repo.getDb();
    const staff = db.tables.staffProfiles.find((s) => s.schoolId === schoolId && s.userId === userId);
    const student = db.tables.students.find((s) => s.schoolId === schoolId && s.userId === userId);
    const borrowerId = staff?.id ?? student?.id ?? null;
    const loans = borrowerId
      ? this.repo.store.loans.filter((l) => l.schoolId === schoolId && l.borrowerId === borrowerId)
      : [];
    const reservations = borrowerId
      ? this.repo.store.reservations.filter(
          (r) => r.schoolId === schoolId && r.borrowerId === borrowerId
        )
      : [];
    return {
      borrowerType: staff ? 'STAFF' : student ? 'STUDENT' : null,
      borrowerId,
      loans,
      reservations,
      catalogCount: this.repo.store.titles.filter((t) => t.schoolId === schoolId).length,
    };
  }
}
