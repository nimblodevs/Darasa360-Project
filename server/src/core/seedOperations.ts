import { generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import {
  createEmptyTransportState,
  type TransportStoreState,
} from '../modules/transport/index.ts';
import {
  createEmptyVisitorsState,
  type VisitorsStoreState,
} from '../modules/visitors/index.ts';
import {
  createEmptyLibraryState,
  type LibraryStoreState,
} from '../modules/library/index.ts';

function addDaysYmd(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export function seedOperationsDataIfEmpty(db: DarasaDatabase): void {
  const tables = db.tables as typeof db.tables & {
    transport?: TransportStoreState;
    visitors?: VisitorsStoreState;
    library?: LibraryStoreState;
  };
  if (!tables.transport) tables.transport = createEmptyTransportState();
  if (!tables.visitors) tables.visitors = createEmptyVisitorsState();
  if (!tables.library) tables.library = createEmptyLibraryState();

  const now = new Date();
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);
  const year = now.getUTCFullYear();

  let transportChanged = false;
  let visitorsChanged = false;
  let libraryChanged = false;

  for (const school of db.tables.schools) {
    if (school.deletedAt !== null) continue;
    const campus = db.tables.campuses.find(
      (c) => c.schoolId === school.id && c.deletedAt === null
    );
    if (!campus) continue;

    const students = db.tables.students
      .filter((s) => s.schoolId === school.id && s.status === 'ACTIVE')
      .slice(0, 6);
    const staff = db.tables.staffProfiles.filter((s) => s.schoolId === school.id);
    const driver = staff[0] ?? null;
    const minder = staff[1] ?? staff[0] ?? null;
    const hostStaff = staff[0] ?? null;
    const currentTerm =
      db.tables.terms.find((t) => t.schoolId === school.id && t.isCurrent && t.deletedAt === null) ??
      db.tables.terms.find((t) => t.schoolId === school.id && t.deletedAt === null) ??
      null;

    // 1. Transport seed
    if (!tables.transport.vehicles.some((v) => v.schoolId === school.id)) {
      const bus1Id = generateUuid();
      const bus2Id = generateUuid();
      tables.transport.vehicles.push(
        {
          id: bus1Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          registrationNumber: 'KDA 123B',
          makeModel: 'Isuzu NQR 51-Seater',
          capacity: 51,
          driverStaffId: driver?.id ?? null,
          driverName: driver?.fullName ?? 'Joseph Kamau',
          minderStaffId: minder?.id ?? null,
          minderName: minder?.fullName ?? 'Mary Wanjiku',
          psvInsuranceExpiry: addDaysYmd(140),
          ntsaInspectionExpiry: addDaysYmd(18), // expiring within 30 days alert
          speedGovernorCertExpiry: addDaysYmd(210),
          tlbLicenseExpiry: addDaysYmd(95),
          status: 'ACTIVE',
          notes: 'Primary morning and evening bus for Thika Road corridor.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: bus2Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          registrationNumber: 'KDB 482G',
          makeModel: 'Mitsubishi FH 33-Seater',
          capacity: 33,
          driverStaffId: driver?.id ?? null,
          driverName: driver?.fullName ?? 'Peter Mwangi',
          minderStaffId: minder?.id ?? null,
          minderName: minder?.fullName ?? 'Grace Akinyi',
          psvInsuranceExpiry: addDaysYmd(240),
          ntsaInspectionExpiry: addDaysYmd(180),
          speedGovernorCertExpiry: addDaysYmd(12), // expiring within 30 days alert
          tlbLicenseExpiry: addDaysYmd(220),
          status: 'ACTIVE',
          notes: 'Assigned to Kilimani & Kileleshwa estates.',
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      const route1Id = generateUuid();
      const route2Id = generateUuid();
      tables.transport.routes.push(
        {
          id: route1Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          name: 'Thika Road — Githurai / Kahawa Sukari / Wendani',
          code: 'RT-01',
          vehicleId: bus1Id,
          direction: 'BOTH',
          termlyFeeCents: 1200000, // KES 12,000
          voteheadCode: 'TRANSPORT',
          isActive: true,
          notes: 'Departs Githurai 45 roundabout at 06:05 EAT.',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: route2Id,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          name: 'Kilimani — Kileleshwa — Yaya Centre',
          code: 'RT-02',
          vehicleId: bus2Id,
          direction: 'BOTH',
          termlyFeeCents: 1500000, // KES 15,000
          voteheadCode: 'TRANSPORT',
          isActive: true,
          notes: 'Compact shuttle route for junior & primary learners.',
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      const stop1a = generateUuid();
      const stop1b = generateUuid();
      const stop1c = generateUuid();
      const stop2a = generateUuid();
      const stop2b = generateUuid();
      tables.transport.stops.push(
        { id: stop1a, routeId: route1Id, stopOrder: 1, stopName: 'Githurai 45 Stage', scheduledTime: '06:05', latitude: -1.2089, longitude: 36.9125 },
        { id: stop1b, routeId: route1Id, stopOrder: 2, stopName: 'Kahawa Sukari Shell', scheduledTime: '06:22', latitude: -1.1965, longitude: 36.9312 },
        { id: stop1c, routeId: route1Id, stopOrder: 3, stopName: 'Kahawa Wendani Gate', scheduledTime: '06:40', latitude: -1.1912, longitude: 36.9388 },
        { id: stop2a, routeId: route2Id, stopOrder: 1, stopName: 'Kileleshwa Arboretum Gate', scheduledTime: '06:20', latitude: -1.2752, longitude: 36.7905 },
        { id: stop2b, routeId: route2Id, stopOrder: 2, stopName: 'Yaya Centre Junction', scheduledTime: '06:42', latitude: -1.2924, longitude: 36.7878 }
      );

      const tripId = generateUuid();
      tables.transport.trips.push({
        id: tripId,
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: campus.id,
        routeId: route1Id,
        routeName: 'Thika Road — Githurai / Kahawa Sukari / Wendani',
        vehicleId: bus1Id,
        vehicleRegistration: 'KDA 123B',
        tripDate: today,
        direction: 'MORNING',
        driverStaffId: driver?.id ?? null,
        minderStaffId: minder?.id ?? null,
        status: 'IN_PROGRESS',
        startedAt: nowIso,
        completedAt: null,
        gateDepartureAt: null,
        gateArrivalAt: null,
        gateLoggedByUserId: null,
        notes: 'Morning pickup in progress.',
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      students.slice(0, 4).forEach((s, idx) => {
        const stopId = idx % 2 === 0 ? stop1b : stop1c;
        const stopName = idx % 2 === 0 ? 'Kahawa Sukari Shell' : 'Kahawa Wendani Gate';
        tables.transport!.subscriptions.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          studentId: s.id,
          studentName: `${s.firstName} ${s.lastName}`.trim(),
          admissionNumber: s.admissionNumber,
          routeId: route1Id,
          routeName: 'Thika Road — Githurai / Kahawa Sukari / Wendani',
          stopId,
          stopName,
          academicTermId: currentTerm?.id ?? null,
          termLabel: currentTerm?.name ?? `Term 1 ${year}`,
          subscriptionType: 'TWO_WAY',
          feeCents: 1200000,
          status: 'ACTIVE',
          financeBilledInvoiceId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        tables.transport!.boardingLogs.push({
          id: generateUuid(),
          tripId,
          schoolId: school.id,
          campusId: campus.id,
          studentId: s.id,
          studentName: `${s.firstName} ${s.lastName}`.trim(),
          admissionNumber: s.admissionNumber,
          stopName,
          status: idx < 2 ? 'BOARDED' : 'PENDING',
          boardedAt: idx < 2 ? nowIso : null,
          alightedAt: null,
          handedOverAt: null,
          receivedByName: null,
          receivedByParentLinkId: null,
          verifiedAuthorizedPickup: false,
          recordedByUserId: null,
          notes: null,
          updatedAt: nowIso,
        });
      });

      transportChanged = true;
    }

    // 2. Visitors & Gate seed
    if (!tables.visitors.passes.some((p) => p.schoolId === school.id)) {
      tables.visitors.passes.push(
        {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          kind: 'PRE_INVITED',
          fullName: 'Dr. Samuel Ochieng',
          phoneMasked: '254****6781',
          phoneLast4: '6781',
          idOrPassportMasked: null,
          idAnonymizedAt: null,
          vehicleRegistration: 'KCY 309M',
          purpose: 'INSPECTOR_MOE',
          hostStaffId: hostStaff?.id ?? null,
          hostStaffName: hostStaff?.fullName ?? 'School Principal',
          expectedAt: new Date(now.getTime() + 2 * 3600 * 1000).toISOString(),
          otpCode: '482910',
          passCode: `VIS-${year}-0001`,
          badgeNumber: null,
          status: 'SCHEDULED',
          checkedInAt: null,
          checkedOutAt: null,
          checkedInByGuardUserId: null,
          checkedOutByGuardUserId: null,
          notes: 'Ministry of Education quality assurance visit.',
          createdByUserId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          kind: 'WALK_IN',
          fullName: 'Beatrice Njeri',
          phoneMasked: '254****4419',
          phoneLast4: '4419',
          idOrPassportMasked: '28****94',
          idAnonymizedAt: null,
          vehicleRegistration: 'KDH 774P',
          purpose: 'SUPPLIER',
          hostStaffId: hostStaff?.id ?? null,
          hostStaffName: hostStaff?.fullName ?? 'Procurement Desk',
          expectedAt: null,
          otpCode: null,
          passCode: `VIS-${year}-0002`,
          badgeNumber: 'B-104',
          status: 'CHECKED_IN',
          checkedInAt: new Date(now.getTime() - 45 * 60 * 1000).toISOString(),
          checkedOutAt: null,
          checkedInByGuardUserId: null,
          checkedOutByGuardUserId: null,
          notes: 'Stationery delivery for Term 1 science labs.',
          createdByUserId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
      );

      if (students[0]) {
        tables.visitors.studentReleases.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          studentId: students[0].id,
          studentName: `${students[0].firstName} ${students[0].lastName}`.trim(),
          admissionNumber: students[0].admissionNumber,
          leaveRequestId: null,
          gatePassCode: `GP-${year}-0001`,
          delegatedPin: '739204',
          reason: 'Scheduled dental appointment at Aga Khan Hospital.',
          validUntil: new Date(now.getTime() + 6 * 3600 * 1000).toISOString(),
          status: 'ISSUED',
          collectedByName: null,
          collectedByRelationship: null,
          collectedByNationalIdMasked: null,
          verificationMethod: null,
          releasedAt: null,
          releasedByGuardUserId: null,
          issuedByUserId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      if (!tables.visitors.policies.some((p) => p.schoolId === school.id)) {
        tables.visitors.policies.push({
          schoolId: school.id,
          retentionDays: 90,
          overstayHoursThreshold: 4,
          updatedAt: nowIso,
        });
      }

      visitorsChanged = true;
    }

    // 3. Library seed
    if (!tables.library.titles.some((t) => t.schoolId === school.id)) {
      const seedTitles = [
        {
          title: 'KLB Visionary Mathematics Grade 7',
          author: 'Kenya Literature Bureau',
          publisher: 'KLB',
          isbn: '9789966109012',
          category: 'TEXTBOOK' as const,
          curriculum: 'CBC' as const,
          subject: 'Mathematics',
          gradeLevel: 'Grade 7',
          edition: '2024 Revised',
          replacementCostCents: 85000,
          shelfLocation: 'A-12',
          copyCount: 6,
        },
        {
          title: 'Mentor Integrated Science Grade 8',
          author: 'J. M. Njoroge & A. W. Muthoni',
          publisher: 'Mentor Publishing',
          isbn: '9789914402218',
          category: 'TEXTBOOK' as const,
          curriculum: 'CBC' as const,
          subject: 'Integrated Science',
          gradeLevel: 'Grade 8',
          edition: '2025 Edition',
          replacementCostCents: 98000,
          shelfLocation: 'B-04',
          copyCount: 5,
        },
        {
          title: 'Kiswahili Kitukuzwe Kidato cha 3',
          author: 'Longhorn Publishers',
          publisher: 'Longhorn',
          isbn: '9789966364129',
          category: 'TEXTBOOK' as const,
          curriculum: '8-4-4' as const,
          subject: 'Kiswahili',
          gradeLevel: 'Form 3',
          edition: '3rd Edition',
          replacementCostCents: 92000,
          shelfLocation: 'C-08',
          copyCount: 4,
        },
        {
          title: 'The River and the Source',
          author: 'Margaret A. Ogola',
          publisher: 'Focus Publishers',
          isbn: '9789966882059',
          category: 'STORYBOOK' as const,
          curriculum: 'GENERAL' as const,
          subject: 'Literature',
          gradeLevel: 'Senior',
          edition: 'Reprint',
          replacementCostCents: 75000,
          shelfLocation: 'LIT-03',
          copyCount: 3,
        },
        {
          title: 'Oxford Advanced Learner Dictionary',
          author: 'Oxford University Press',
          publisher: 'OUP',
          isbn: '9780194798488',
          category: 'REFERENCE' as const,
          curriculum: 'GENERAL' as const,
          subject: 'English',
          gradeLevel: 'All Grades',
          edition: '10th Edition',
          replacementCostCents: 280000,
          shelfLocation: 'REF-01',
          copyCount: 2,
        },
        {
          title: 'Spotlight Agriculture & Nutrition Grade 7',
          author: 'Spotlight Publishers EA',
          publisher: 'Spotlight',
          isbn: '9789914408920',
          category: 'TEXTBOOK' as const,
          curriculum: 'CBC' as const,
          subject: 'Agriculture',
          gradeLevel: 'Grade 7',
          edition: '2024',
          replacementCostCents: 78000,
          shelfLocation: 'D-02',
          copyCount: 4,
        },
      ];

      let seq = 1;
      const createdTitleIds: string[] = [];
      const firstTwoCopies: Array<{ id: string; titleId: string; title: string; acc: string; bc: string }> = [];

      for (const spec of seedTitles) {
        const titleId = generateUuid();
        createdTitleIds.push(titleId);
        tables.library.titles.push({
          id: titleId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          title: spec.title,
          author: spec.author,
          publisher: spec.publisher,
          isbn: spec.isbn,
          category: spec.category,
          curriculum: spec.curriculum,
          subject: spec.subject,
          gradeLevel: spec.gradeLevel,
          edition: spec.edition,
          replacementCostCents: spec.replacementCostCents,
          shelfLocation: spec.shelfLocation,
          description: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        for (let i = 0; i < spec.copyCount; i += 1) {
          const copyId = generateUuid();
          const acc = `LIB-${year}-${String(seq).padStart(4, '0')}`;
          const bc = `D360${String(10000000 + seq * 137).slice(-8)}`;
          seq += 1;
          tables.library.copies.push({
            id: copyId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: campus.id,
            titleId,
            accessionNumber: acc,
            barcode: bc,
            condition: i === 0 ? 'NEW' : 'GOOD',
            status: 'AVAILABLE',
            acquiredAt: addDaysYmd(-60),
            notes: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          if (firstTwoCopies.length < 2 && i === 0) {
            firstTwoCopies.push({ id: copyId, titleId, title: spec.title, acc, bc });
          }
        }
      }

      // Borrow policies
      tables.library.policies.push(
        {
          id: generateUuid(),
          schoolId: school.id,
          borrowerType: 'STUDENT',
          maxActiveLoans: 3,
          loanDurationDays: 14,
          maxRenewals: 1,
          gracePeriodDays: 2,
          dailyOverdueFineCents: 2000,
          maxFineCents: 50000,
          updatedAt: nowIso,
        },
        {
          id: generateUuid(),
          schoolId: school.id,
          borrowerType: 'TEACHER',
          maxActiveLoans: 8,
          loanDurationDays: 30,
          maxRenewals: 2,
          gracePeriodDays: 5,
          dailyOverdueFineCents: 0,
          maxFineCents: 0,
          updatedAt: nowIso,
        },
        {
          id: generateUuid(),
          schoolId: school.id,
          borrowerType: 'NON_TEACHING_STAFF',
          maxActiveLoans: 4,
          loanDurationDays: 21,
          maxRenewals: 1,
          gracePeriodDays: 3,
          dailyOverdueFineCents: 1000,
          maxFineCents: 30000,
          updatedAt: nowIso,
        }
      );

      // Seed 2 active loans + 1 reservation
      if (students[0] && firstTwoCopies[0]) {
        const c = tables.library.copies.find((x) => x.id === firstTwoCopies[0].id);
        if (c) c.status = 'ISSUED';
        tables.library.loans.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          copyId: firstTwoCopies[0].id,
          titleId: firstTwoCopies[0].titleId,
          titleName: firstTwoCopies[0].title,
          accessionNumber: firstTwoCopies[0].acc,
          barcode: firstTwoCopies[0].bc,
          borrowerType: 'STUDENT',
          borrowerId: students[0].id,
          borrowerName: `${students[0].firstName} ${students[0].lastName}`.trim(),
          borrowerIdentifier: students[0].admissionNumber,
          loanType: 'GENERAL',
          academicTermId: currentTerm?.id ?? null,
          classSectionId: null,
          issuedAt: new Date(now.getTime() - 18 * 86_400_000).toISOString(),
          dueDate: addDaysYmd(-4), // overdue demo
          returnedAt: null,
          renewalsCount: 0,
          status: 'OVERDUE',
          conditionOut: 'GOOD',
          conditionIn: null,
          fineAssessedCents: 0,
          fineWaivedCents: 0,
          fineWaivedReason: null,
          fineWaivedByUserId: null,
          issuedByUserId: null,
          returnedByUserId: null,
          notes: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      if (students[1] && firstTwoCopies[1]) {
        const c = tables.library.copies.find((x) => x.id === firstTwoCopies[1].id);
        if (c) c.status = 'ISSUED';
        tables.library.loans.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          copyId: firstTwoCopies[1].id,
          titleId: firstTwoCopies[1].titleId,
          titleName: firstTwoCopies[1].title,
          accessionNumber: firstTwoCopies[1].acc,
          barcode: firstTwoCopies[1].bc,
          borrowerType: 'STUDENT',
          borrowerId: students[1].id,
          borrowerName: `${students[1].firstName} ${students[1].lastName}`.trim(),
          borrowerIdentifier: students[1].admissionNumber,
          loanType: 'TERMLY_TEXTBOOK',
          academicTermId: currentTerm?.id ?? null,
          classSectionId: null,
          issuedAt: new Date(now.getTime() - 5 * 86_400_000).toISOString(),
          dueDate: addDaysYmd(45),
          returnedAt: null,
          renewalsCount: 0,
          status: 'ACTIVE',
          conditionOut: 'NEW',
          conditionIn: null,
          fineAssessedCents: 0,
          fineWaivedCents: 0,
          fineWaivedReason: null,
          fineWaivedByUserId: null,
          issuedByUserId: null,
          returnedByUserId: null,
          notes: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      if (students[2] && createdTitleIds[3]) {
        tables.library.reservations.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          titleId: createdTitleIds[3],
          titleName: 'The River and the Source',
          borrowerType: 'STUDENT',
          borrowerId: students[2].id,
          borrowerName: `${students[2].firstName} ${students[2].lastName}`.trim(),
          status: 'WAITING',
          queuePosition: 1,
          reservedCopyId: null,
          reservedAccessionNumber: null,
          holdExpiresAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      libraryChanged = true;
    }
  }

  if (transportChanged) db.flushTransportState();
  if (visitorsChanged) db.flushVisitorsState();
  if (libraryChanged) db.flushLibraryState();
}
