import { generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import type { ExamsRepository, ReportCardPdfService } from '../modules/exams/index.ts';
import type { FinanceInvoicingService } from '../modules/finance/index.ts';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function dateYmdOffset(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 86_400_000).toISOString().slice(0, 10);
}

const TEACHER_SUBJECT_COMMENTS = [
  'Consistent analytical accuracy and well-organized workbook evidence.',
  'Strong conceptual grasp; demonstrates initiative during group tasks.',
  'Steady progress; focus on showing intermediate working steps cleanly.',
  'Active participation in practical sessions and clear oral explanations.',
  'Encouraging effort; extra targeted revision will boost confidence.',
];

const CLASS_TEACHER_REMARKS = [
  'Polite, dependable learner who collaborates well with peers across learning areas.',
  'Shows strong curiosity and discipline; maintains neat daily portfolio tasks.',
  'Steady academic improvement this term; keep up the consistent reading habit.',
  'Respectful and attentive in class; actively contributes to co-curricular clubs.',
];

const PRINCIPAL_REMARKS = [
  'Commendable overall performance. Keep aiming for excellence.',
  'Solid term results; maintain focus and time management next cycle.',
  'Promising potential; sustain this positive trajectory across all subjects.',
];

/**
 * Idempotent enrichment seeder for Exams & Marks, Report Card Bundles,
 * Grading Scales, Student Remarks, Templates, and Fee Clearance Bypasses.
 */
export function seedExamsDataIfEmpty(input: {
  db: DarasaDatabase;
  examsRepo: ExamsRepository;
  examsPdf: ReportCardPdfService;
  financeInvoicing: FinanceInvoicingService;
}): number {
  const { db, examsRepo, examsPdf, financeInvoicing } = input;
  if (process.env.NODE_ENV === 'production') {
    return 0;
  }

  let inserted = 0;

  db.transaction(() => {
    const schools = db.tables.schools.filter((s) => s.deletedAt === null);

    for (const school of schools) {
      const domain =
        school.code === 'ARA'
          ? 'acaciaridge.ac.ke'
          : school.code === 'GWP'
            ? 'greenwoodprep.ac.ke'
            : school.code === 'FPH'
              ? 'flamingopeak.ac.ke'
              : `${school.code.toLowerCase()}.darasa360.local`;

      const year = db.tables.academicYears.find(
        (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
      );
      if (!year) continue;

      const terms = db.tables.terms
        .filter(
          (t) =>
            t.schoolId === school.id &&
            t.academicYearId === year.id &&
            t.deletedAt === null
        )
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      const term1 = terms[0];
      if (!term1) continue;

      const principal =
        db.tables.users.find(
          (u) =>
            u.deletedAt === null &&
            (u.email.toLowerCase() === `principal@${domain}` ||
              u.email.toLowerCase().includes('orgadmin@'))
        ) ?? null;
      const teacherUser =
        db.tables.users.find(
          (u) => u.deletedAt === null && u.email.toLowerCase() === `teacher@${domain}`
        ) ?? null;
      const actorUserId = principal?.id ?? 'system';
      const teacherActorId = teacherUser?.id ?? actorUserId;
      const teacherActorName = teacherUser?.fullName ?? 'Subject Teacher';

      // 1) Ensure default report card branding template per school
      const hasTemplate = examsRepo.store.templates.some((t) => t.schoolId === school.id);
      if (!hasTemplate) {
        examsRepo.upsertTemplate({
          schoolId: school.id,
          version: 1,
          headerColorHex:
            school.code === 'ARA'
              ? '#1B6E1B'
              : school.code === 'GWP'
                ? '#0F5132'
                : '#1E3A5F',
          showCbcCompetencies: true,
          footerNote: `${school.name} Official Transcript — Verify online using the QR code above.`,
          updatedAt: daysAgoIso(10),
        });
        inserted += 1;
      }

      const activeClasses = db.tables.classes
        .filter(
          (c) =>
            c.schoolId === school.id &&
            c.deletedAt === null &&
            c.status !== 'INACTIVE'
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      const activeSubjects = db.tables.subjects
        .filter(
          (s) =>
            s.schoolId === school.id &&
            s.deletedAt === null &&
            s.status !== 'INACTIVE'
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      if (activeClasses.length === 0 || activeSubjects.length === 0) continue;

      // Ensure demo teacher has at least 2 active class/subject assignments so teacher marks-entry works out of the box
      if (teacherUser) {
        const teacherStaff = db.tables.staffProfiles.find(
          (sp) =>
            sp.schoolId === school.id &&
            sp.userId === teacherUser.id &&
            sp.deletedAt === null
        );
        if (teacherStaff) {
          const existingAssignments = db.tables.teacherAssignments.filter(
            (ta) =>
              ta.schoolId === school.id &&
              ta.staffId === teacherStaff.id &&
              ta.academicYearId === year.id &&
              ta.deletedAt === null
          );
          if (existingAssignments.length === 0) {
            const targetCls = activeClasses[0];
            db.tables.teacherAssignments.push({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              campusId: targetCls.campusId,
              academicYearId: year.id,
              classId: targetCls.id,
              subjectId: activeSubjects[0].id,
              staffId: teacherStaff.id,
              roleType: 'SUBJECT_TEACHER',
              effectiveFrom: year.startDate,
              effectiveTo: year.endDate,
              isActive: true,
              createdAt: daysAgoIso(30),
              updatedAt: daysAgoIso(30),
              deletedAt: null,
            } as never);
            inserted += 1;
          }
        }
      }

      // 2) Ensure 3 Exam Cycles per school: Published EOT, Open Midterm, Draft CAT
      const cycleSpecs = [
        {
          code: `${term1.code}-EOT`.toUpperCase(),
          name: `${term1.name} End-of-Term Assessment`,
          examType: 'end_term' as const,
          curriculumCode: 'CBE',
          maxScore: 100,
          status: 'published' as const,
          startsAt: dateYmdOffset(-16),
          endsAt: dateYmdOffset(-11),
          publishedAt: daysAgoIso(4),
          createdDaysAgo: 18,
        },
        {
          code: `${term1.code}-MID`.toUpperCase(),
          name: `${term1.name} Midterm Evaluation`,
          examType: 'midterm' as const,
          curriculumCode: 'CBE',
          maxScore: 50,
          status: 'open_for_marks' as const,
          startsAt: dateYmdOffset(-3),
          endsAt: dateYmdOffset(4),
          publishedAt: null,
          createdDaysAgo: 5,
        },
        {
          code: `${term1.code}-CAT1`.toUpperCase(),
          name: `${term1.name} Continuous Assessment (CAT 1)`,
          examType: 'cat' as const,
          curriculumCode: 'CBE',
          maxScore: 30,
          status: 'draft' as const,
          startsAt: dateYmdOffset(7),
          endsAt: dateYmdOffset(10),
          publishedAt: null,
          createdDaysAgo: 2,
        },
      ];

      const storedCyclesByCode = new Map<string, ReturnType<typeof examsRepo.insertExamCycle>>();
      for (const spec of cycleSpecs) {
        let cycle = examsRepo
          .listStoredExamCycles(school.id)
          .find((c) => c.code.toUpperCase() === spec.code);
        if (!cycle) {
          cycle = examsRepo.insertExamCycle({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            academicYearId: year.id,
            academicTermId: term1.id,
            name: spec.name,
            code: spec.code,
            examType: spec.examType,
            curriculumCode: spec.curriculumCode,
            maxScore: spec.maxScore,
            status: spec.status,
            startsAt: spec.startsAt,
            endsAt: spec.endsAt,
            publishedAt: spec.publishedAt,
            createdByUserId: actorUserId,
            createdAt: daysAgoIso(spec.createdDaysAgo),
            updatedAt: daysAgoIso(Math.max(1, spec.createdDaysAgo - 2)),
          });
          inserted += 1;
        }
        storedCyclesByCode.set(spec.code, cycle);
      }

      const eotCycle = storedCyclesByCode.get(`${term1.code}-EOT`.toUpperCase());
      const midCycle = storedCyclesByCode.get(`${term1.code}-MID`.toUpperCase());

      // 3) Seed complete marks, remarks, and published report cards for Published EOT cycle
      if (eotCycle) {
        const targetClasses = activeClasses;
        const targetSubjects = activeSubjects.slice(0, 5);
        let cycleModified = false;

        for (let cIdx = 0; cIdx < targetClasses.length; cIdx++) {
          const cls = targetClasses[cIdx];
          const students = examsRepo.listClassStudents({
            schoolId: school.id,
            academicYearId: year.id,
            academicTermId: term1.id,
            classId: cls.id,
          });
          if (students.length === 0) continue;

          const existingEotMarksByKey = new Map(
            examsRepo
              .listMarksForCycle(school.id, eotCycle.id, { classId: cls.id })
              .map((m) => [`${m.studentId}|${m.subjectId}`, m])
          );

          for (let sIdx = 0; sIdx < students.length; sIdx++) {
            const stu = students[sIdx];
            const subjectResultsForCard: Array<{
              subjectId: string;
              subjectCode: string;
              subjectName: string;
              score: number | null;
              grade: string;
              cbcLevel: string | null;
              teacherComment: string | null;
            }> = [];

            for (let subIdx = 0; subIdx < targetSubjects.length; subIdx++) {
              const subj = targetSubjects[subIdx];
              const existingMark = existingEotMarksByKey.get(`${stu.id}|${subj.id}`);

              if (existingMark) {
                subjectResultsForCard.push({
                  subjectId: subj.id,
                  subjectCode: subj.code,
                  subjectName: subj.name,
                  score: existingMark.isAbsent ? null : existingMark.percentage,
                  grade: existingMark.grade,
                  cbcLevel: existingMark.cbcLevel,
                  teacherComment: existingMark.teacherComment,
                });
                continue;
              }

              // Make one learner absent in one subject for realistic ABS reporting
              const isAbsent = sIdx === students.length - 1 && subIdx === targetSubjects.length - 1 && students.length > 2;
              const seedVal =
                (stu.admissionNumber.charCodeAt(stu.admissionNumber.length - 1) * 7 +
                  subIdx * 11 +
                  cIdx * 5 +
                  sIdx * 3) %
                38;
              const rawScore = isAbsent ? null : 56 + seedVal; // 56..93 out of 100
              const percentage = rawScore;
              const band =
                percentage !== null
                  ? examsRepo.resolveGradeFromBands(school.id, eotCycle.curriculumCode, percentage)
                  : null;
              const teacherComment = isAbsent
                ? 'Excused absence — makeup assessment pending.'
                : TEACHER_SUBJECT_COMMENTS[(sIdx + subIdx) % TEACHER_SUBJECT_COMMENTS.length];

              examsRepo.upsertExamMark({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: stu.campusId,
                examCycleId: eotCycle.id,
                academicYearId: year.id,
                academicTermId: term1.id,
                classId: cls.id,
                subjectId: subj.id,
                studentId: stu.id,
                rawScore,
                maxScore: eotCycle.maxScore,
                percentage,
                grade: isAbsent ? 'ABS' : band!.grade,
                points: isAbsent ? null : band!.points,
                cbcLevel: isAbsent ? 'Absent' : band!.label,
                isAbsent,
                teacherComment,
                enteredByUserId: teacherActorId,
                enteredByName: teacherActorName,
                enteredAt: daysAgoIso(6),
                updatedAt: daysAgoIso(5),
              });
              inserted += 1;
              cycleModified = true;

              subjectResultsForCard.push({
                subjectId: subj.id,
                subjectCode: subj.code,
                subjectName: subj.name,
                score: percentage,
                grade: isAbsent ? 'ABS' : band!.grade,
                cbcLevel: isAbsent ? 'Absent' : band!.label,
                teacherComment,
              });
            }

            // Ensure class teacher & principal remarks exist
            const hasRemark = examsRepo
              .listStudentRemarksForCycle(school.id, eotCycle.id)
              .some((r) => r.studentId === stu.id);
            const ctRemark = CLASS_TEACHER_REMARKS[sIdx % CLASS_TEACHER_REMARKS.length];
            const prRemark = PRINCIPAL_REMARKS[sIdx % PRINCIPAL_REMARKS.length];
            if (!hasRemark) {
              examsRepo.upsertStudentRemark({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: stu.campusId,
                examCycleId: eotCycle.id,
                studentId: stu.id,
                classTeacherComment: ctRemark,
                principalComment: prRemark,
                updatedByUserId: actorUserId,
                updatedAt: daysAgoIso(5),
              });
              inserted += 1;
              cycleModified = true;
            }

            // Ensure published ReportCardRecord keyed to eotCycle.id exists
            const existingRc = examsRepo.findReportCardByCycleAndStudent(
              school.id,
              eotCycle.id,
              stu.id
            );
            if (!existingRc && subjectResultsForCard.length > 0) {
              const numericScores = subjectResultsForCard
                .map((r) => r.score)
                .filter((v): v is number => v !== null);
              const overallScore =
                numericScores.length > 0
                  ? Math.round(
                      (numericScores.reduce((acc, v) => acc + v, 0) / numericScores.length) * 10
                    ) / 10
                  : null;
              const overallBand =
                overallScore !== null
                  ? examsRepo.resolveGradeFromBands(school.id, eotCycle.curriculumCode, overallScore)
                  : { grade: 'ABS', label: 'Absent', points: null, remark: 'Learner absent.' };

              const rcId = generateUuid();
              const verificationHash = examsPdf.computeVerificationHash({
                schoolId: school.id,
                studentId: stu.id,
                reportCardId: rcId,
                overallGrade: overallBand.grade,
              });
              const sectionKey = examsRepo.resolveStudentClassSectionKey(stu);

              db.upsertReportCard({
                id: rcId,
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: stu.campusId,
                studentId: stu.id,
                academicYearId: year.id,
                academicTermId: term1.id,
                termLabel: `${term1.name} (${year.name})`,
                curriculumCode: eotCycle.curriculumCode,
                overallGrade: overallBand.grade,
                overallScore,
                cbcCompetencySummary: overallBand.remark ?? overallBand.label,
                classTeacherComment: ctRemark,
                principalComment: prRemark,
                subjectResults: subjectResultsForCard,
                examCycleId: eotCycle.id,
                classSectionId: sectionKey.id,
                verificationHash,
                pdfFileKey: null,
                templateVersionRendered: null,
                pageCount: null,
                publishedAt: daysAgoIso(4),
                createdAt: daysAgoIso(4),
                updatedAt: daysAgoIso(4),
              });
              inserted += 1;
            }
          }
        }
        if (cycleModified) {
          examsRepo.persist();
        }
      }

      // 4) Seed partial live marks in Open Midterm Cycle (/50) so Graded/Missing/Absent states are populated
      if (midCycle) {
        const midClasses = activeClasses;
        const midSubjects = activeSubjects.slice(0, 3);
        let midModified = false;

        for (let cIdx = 0; cIdx < midClasses.length; cIdx++) {
          const cls = midClasses[cIdx];
          const students = examsRepo.listClassStudents({
            schoolId: school.id,
            academicYearId: year.id,
            academicTermId: term1.id,
            classId: cls.id,
          });
          if (students.length === 0) continue;

          // Only seed if this class has no midterm marks yet (preserve teacher live edits)
          const hasAnyMidMark = examsRepo.listMarksForCycle(school.id, midCycle.id, {
            classId: cls.id,
          }).length > 0;
          if (hasAnyMidMark) continue;

          for (let subIdx = 0; subIdx < midSubjects.length; subIdx++) {
            const subj = midSubjects[subIdx];
            // Grade ~75% of learners so some rows stay "Missing" for teachers to complete
            const cutoff = Math.max(1, Math.ceil(students.length * 0.75));
            for (let sIdx = 0; sIdx < cutoff; sIdx++) {
              const stu = students[sIdx];
              const isAbsent = sIdx === cutoff - 1 && subIdx === 0 && students.length >= 3;
              const rawScore = isAbsent
                ? null
                : 28 + ((stu.firstName.charCodeAt(0) + subIdx * 6 + sIdx * 4) % 21); // 28..48 / 50
              const percentage =
                rawScore !== null
                  ? Math.round((rawScore / midCycle.maxScore) * 1000) / 10
                  : null;
              const band =
                percentage !== null
                  ? examsRepo.resolveGradeFromBands(school.id, midCycle.curriculumCode, percentage)
                  : null;

              examsRepo.upsertExamMark({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: stu.campusId,
                examCycleId: midCycle.id,
                academicYearId: year.id,
                academicTermId: term1.id,
                classId: cls.id,
                subjectId: subj.id,
                studentId: stu.id,
                rawScore,
                maxScore: midCycle.maxScore,
                percentage,
                grade: isAbsent ? 'ABS' : band!.grade,
                points: isAbsent ? null : band!.points,
                cbcLevel: isAbsent ? 'Absent' : band!.label,
                isAbsent,
                teacherComment: isAbsent
                  ? 'Absent on exam day — rescheduled sit.'
                  : TEACHER_SUBJECT_COMMENTS[(sIdx + subIdx + 1) % TEACHER_SUBJECT_COMMENTS.length],
                enteredByUserId: teacherActorId,
                enteredByName: teacherActorName,
                enteredAt: daysAgoIso(1),
                updatedAt: daysAgoIso(1),
              });
              inserted += 1;
              midModified = true;
            }
          }
        }
        if (midModified) {
          examsRepo.persist();
        }
      }

      // 5) Seed sample Fee Clearance Bypasses for Report Card Bundles & Fee Clearance Gate
      const schoolCards = examsRepo.listReportCardsForSchool(school.id);
      if (schoolCards.length > 0 && examsRepo.listFeeClearanceBypasses(school.id).length === 0) {
        const cardsWithBalance = schoolCards
          .map((rc) => ({
            rc,
            balance: financeInvoicing.getStudentOutstandingBalance(school.id, rc.studentId),
          }))
          .sort((a, b) => b.balance - a.balance);

        const firstTarget = cardsWithBalance[0];
        if (firstTarget) {
          examsRepo.insertFeeClearanceBypass({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: firstTarget.rc.campusId,
            studentId: firstTarget.rc.studentId,
            reportCardId: firstTarget.rc.id,
            reason: 'Approved parent installment arrangement signed with Bursar.',
            outstandingBalanceAtGrant: firstTarget.balance > 0 ? firstTarget.balance : 12500,
            thresholdAtGrant: 1000,
            currency: 'KES',
            grantedByUserId: actorUserId,
            grantedByName: principal?.fullName ?? 'School Principal',
            grantedAt: daysAgoIso(2),
            expiresAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
            revokedAt: null,
            revokedByUserId: null,
          });
          inserted += 1;
        }

        const secondTarget = cardsWithBalance[1];
        if (secondTarget) {
          examsRepo.insertFeeClearanceBypass({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: secondTarget.rc.campusId,
            studentId: secondTarget.rc.studentId,
            reportCardId: secondTarget.rc.id,
            reason: 'Temporary bursary review hold (revoked after term reconciliation).',
            outstandingBalanceAtGrant: secondTarget.balance > 0 ? secondTarget.balance : 8000,
            thresholdAtGrant: 1000,
            currency: 'KES',
            grantedByUserId: actorUserId,
            grantedByName: principal?.fullName ?? 'School Principal',
            grantedAt: daysAgoIso(6),
            expiresAt: null,
            revokedAt: daysAgoIso(1),
            revokedByUserId: actorUserId,
          });
          inserted += 1;
        }
      }
    }
  });

  return inserted;
}
