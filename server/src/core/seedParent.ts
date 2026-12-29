import { encryptSecret, generateUuid, hashPassword } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import { getNairobiClock } from '../modules/parent/index.ts';

const DEMO_PASSWORD = 'Password123!';

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function dateYmdOffset(daysOffset: number): string {
  const base = new Date(Date.now() + daysOffset * 86_400_000);
  return getNairobiClock(base).ymd;
}

export function seedParentDataIfEmpty(input: {
  db: DarasaDatabase;
  encryptionKey: Buffer;
}): number {
  const { db, encryptionKey } = input;
  if (process.env.NODE_ENV === 'production') {
    return 0;
  }

  let inserted = 0;
  const nowIso = new Date().toISOString();
  const demoPasswordHash = hashPassword(DEMO_PASSWORD);
  const gateRole = db.tables.roles.find((r) => r.key === 'gate_security');

  db.transaction(() => {
    for (const school of db.tables.schools) {
      if (school.deletedAt !== null) continue;
      const campuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (campuses.length === 0) continue;

      const domain =
        school.code === 'ARA'
          ? 'acaciaridge.ac.ke'
          : school.code === 'GWP'
            ? 'greenwoodprep.ac.ke'
            : school.code === 'FPH'
              ? 'flamingopeak.ac.ke'
              : `${school.code.toLowerCase()}.darasa360.local`;

      // 1) Seed a Gate Security Officer per school for gate pickup verification testing
      if (gateRole) {
        let gateUser = db.tables.users.find(
          (u) => u.email.toLowerCase() === `gate@${domain}` && u.deletedAt === null
        );
        if (!gateUser) {
          gateUser = db.insertUser({
            id: generateUuid(),
            email: `gate@${domain}`,
            passwordHash: demoPasswordHash,
            fullName:
              school.code === 'ARA'
                ? 'Josephat Kibet (Gate Security)'
                : `${school.code} Gate Security`,
            status: 'ACTIVE',
            isPlatformAdmin: false,
            emailVerified: true,
            emailVerifiedAt: daysAgoIso(30),
            emailVerificationTokenHash: null,
            emailVerificationExpiresAt: null,
            twoFactorEnabled: false,
            twoFactorMethod: null,
            twoFactorSecretEncrypted: null,
            twoFactorEmailOtpHash: null,
            twoFactorEmailOtpExpiresAt: null,
            twoFactorRecoveryCodesHash: [],
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(30),
            deletedAt: null,
          });
          inserted += 1;
        }
        const existingGateMem = db.tables.schoolMemberships.find(
          (m) => m.schoolId === school.id && m.userId === gateUser!.id && m.deletedAt === null
        );
        if (!existingGateMem) {
          const mem = db.insertSchoolMembership({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            userId: gateUser.id,
            scope: 'CAMPUS',
            status: 'ACTIVE',
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(30),
            deletedAt: null,
          });
          db.insertCampusMembership({
            id: generateUuid(),
            schoolMembershipId: mem.id,
            campusId: campuses[0].id,
            organizationId: school.organizationId,
            schoolId: school.id,
            createdAt: daysAgoIso(30),
            deletedAt: null,
          });
          db.insertMembershipRole({
            id: generateUuid(),
            schoolMembershipId: mem.id,
            roleId: gateRole.id,
            grantedBy: null,
            grantedAt: daysAgoIso(30),
          });
          inserted += 1;
        }
      }

      // 2) Backfill parent_profiles and parent_student_links for guardians linked to users
      const schoolGuardians = db.tables.guardians.filter(
        (g) => g.schoolId === school.id && g.deletedAt === null && Boolean(g.userId)
      );
      for (const guardian of schoolGuardians) {
        if (!guardian.userId) continue;
        const hasProfile = db.tables.parentProfiles.some(
          (p) => p.schoolId === school.id && p.userId === guardian.userId
        );
        if (!hasProfile) {
          db.upsertParentProfile({
            userId: guardian.userId,
            schoolId: school.id,
            organizationId: school.organizationId,
            nationalIdEncrypted: guardian.nationalIdNumber
              ? encryptSecret(guardian.nationalIdNumber, encryptionKey)
              : encryptSecret('29481722', encryptionKey),
            preferredLanguage: 'en',
            notificationPreferences: {
              sms: true,
              push: true,
              email: false,
              quietHours: true,
            },
            createdAt: daysAgoIso(20),
            updatedAt: nowIso,
          });
          inserted += 1;
        }

        const sgs = db.tables.studentGuardians.filter(
          (sg) =>
            sg.schoolId === school.id &&
            sg.guardianId === guardian.id &&
            sg.deletedAt === null
        );
        for (const sg of sgs) {
          const existsLink = db.tables.parentStudentLinks.some(
            (l) =>
              l.schoolId === school.id &&
              l.parentUserId === guardian.userId &&
              l.studentId === sg.studentId
          );
          if (!existsLink) {
            db.insertParentStudentLink({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              parentUserId: guardian.userId,
              studentId: sg.studentId,
              relationship:
                sg.relationship === 'MOTHER'
                  ? 'mother'
                  : sg.relationship === 'FATHER'
                    ? 'father'
                    : 'guardian',
              isPrimaryContact: sg.isPrimary,
              canViewAcademics: true,
              canViewFinance: true,
              isAuthorizedPickup: true,
              status: 'active',
              linkedBy: null,
              verifiedAt: daysAgoIso(20),
              createdAt: daysAgoIso(20),
              updatedAt: nowIso,
            });
            inserted += 1;
          }
        }
      }

      // Ensure parent1 has at least 2 active linked children (siblings — multi-campus when school has 2+ campuses)
      const parent1User = db.tables.users.find(
        (u) => u.email.toLowerCase() === `parent1@${domain}` && u.deletedAt === null
      );
      const activeStudents = db.tables.students.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE'
      );
      if (parent1User && activeStudents.length >= 2) {
        const currentLinks = db.tables.parentStudentLinks.filter(
          (l) => l.schoolId === school.id && l.parentUserId === parent1User.id
        );
        if (currentLinks.length < 2) {
          // Prefer linking a sibling on a second campus if one exists
          const alreadyIds = new Set(currentLinks.map((l) => l.studentId));
          const firstCampusId = currentLinks[0]
            ? activeStudents.find((s) => s.id === currentLinks[0].studentId)?.campusId
            : null;
          const sibling =
            activeStudents.find(
              (s) => !alreadyIds.has(s.id) && firstCampusId && s.campusId !== firstCampusId
            ) ?? activeStudents.find((s) => !alreadyIds.has(s.id));
          if (sibling) {
            db.insertParentStudentLink({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              parentUserId: parent1User.id,
              studentId: sibling.id,
              relationship: 'mother',
              isPrimaryContact: true,
              canViewAcademics: true,
              canViewFinance: true,
              isAuthorizedPickup: true,
              status: 'active',
              linkedBy: null,
              verifiedAt: daysAgoIso(18),
              createdAt: daysAgoIso(18),
              updatedAt: nowIso,
            });
            inserted += 1;
          }
        }
      }

      // 3) Seed Attendance records for linked active students in this school
      const hasAttendance = db.tables.studentAttendance.some((a) => a.schoolId === school.id);
      if (!hasAttendance && activeStudents.length > 0) {
        const sampleStatuses = ['present', 'present', 'present', 'late', 'present', 'excused'] as const;
        for (const stu of activeStudents.slice(0, 8)) {
          for (let offset = -10; offset <= 0; offset++) {
            const d = new Date(Date.now() + offset * 86_400_000);
            const dayOfWeek = d.getUTCDay();
            if (dayOfWeek === 0 || dayOfWeek === 6) continue;
            const ymd = dateYmdOffset(offset);
            const st = sampleStatuses[Math.abs(offset) % sampleStatuses.length];
            db.upsertStudentAttendance({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              campusId: stu.campusId,
              studentId: stu.id,
              classSectionId: null,
              attendanceDate: ymd,
              status: st,
              remarks: st === 'late' ? 'Arrived 10 mins after morning assembly' : st === 'excused' ? 'Medical appointment' : null,
              recordedBy: null,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
            inserted += 1;
          }
        }
      }

      // 4) Seed Report Cards for active students
      const hasReportCards = db.tables.reportCards.some((r) => r.schoolId === school.id);
      const year = db.tables.academicYears.find(
        (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
      );
      const term = year
        ? db.tables.terms.find(
            (t) =>
              t.schoolId === school.id &&
              t.academicYearId === year.id &&
              t.deletedAt === null
          )
        : null;
      const subjects = db.tables.subjects.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null
      );

      if (!hasReportCards && year && term && subjects.length > 0) {
        for (const stu of activeStudents.slice(0, 8)) {
          const subjResults = subjects.slice(0, 5).map((subj, idx) => {
            const score = 72 + ((stu.firstName.charCodeAt(0) + idx * 5) % 24);
            const grade = score >= 80 ? 'EE' : score >= 65 ? 'ME' : 'AE';
            return {
              subjectId: subj.id,
              subjectCode: subj.code,
              subjectName: subj.name,
              score,
              grade,
              cbcLevel: score >= 80 ? 'Exceeding Expectations' : 'Meeting Expectations',
              teacherComment:
                score >= 80
                  ? 'Consistent analytical mastery and neat practical portfolio.'
                  : 'Good engagement; encourage extra weekend revision exercises.',
            };
          });
          const avg = Math.round(
            subjResults.reduce((sum, r) => sum + (r.score ?? 0), 0) / subjResults.length
          );
          db.upsertReportCard({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: stu.campusId,
            studentId: stu.id,
            academicYearId: year.id,
            academicTermId: term.id,
            termLabel: `${term.name} (${year.name})`,
            curriculumCode: 'CBC',
            overallGrade: avg >= 80 ? 'EE1' : avg >= 70 ? 'ME1' : 'ME2',
            overallScore: avg,
            cbcCompetencySummary:
              'Strong communication, collaboration, and critical thinking demonstrated across CBC learning areas.',
            classTeacherComment:
              'Polite, focused learner who actively supports peers during group projects.',
            principalComment:
              'Commendable progress this term. Keep maintaining this momentum.',
            subjectResults: subjResults,
            publishedAt: daysAgoIso(5),
            createdAt: daysAgoIso(5),
            updatedAt: daysAgoIso(5),
          });
          inserted += 1;
        }
      }

      // 5) Seed Leave Requests & Authorized Pickups for parent1
      if (parent1User) {
        const p1Links = db.tables.parentStudentLinks.filter(
          (l) => l.schoolId === school.id && l.parentUserId === parent1User.id && l.status === 'active'
        );
        const firstChild = p1Links[0]
          ? db.tables.students.find((s) => s.id === p1Links[0].studentId)
          : null;

        if (
          firstChild &&
          !db.tables.parentLeaveRequests.some((lr) => lr.schoolId === school.id)
        ) {
          db.insertParentLeaveRequest({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: firstChild.campusId,
            studentId: firstChild.id,
            parentUserId: parent1User.id,
            leaveType: 'early_pickup',
            startDate: dateYmdOffset(1),
            endDate: dateYmdOffset(1),
            reason: 'Dental clinic follow-up at 2:30 PM in Westlands.',
            attachmentUrl: null,
            status: 'pending',
            reviewedBy: null,
            reviewedAt: null,
            reviewNotes: null,
            createdAt: daysAgoIso(1),
            updatedAt: daysAgoIso(1),
          });
          inserted += 1;
        }

        if (
          firstChild &&
          !db.tables.authorizedPickups.some((ap) => ap.schoolId === school.id)
        ) {
          db.insertAuthorizedPickup({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: firstChild.id,
            registeredByParentId: parent1User.id,
            fullName: 'Beatrice Wambui',
            relationship: 'Aunt',
            phone: '+254712345678',
            nationalIdEncrypted: encryptSecret('31849201', encryptionKey),
            nationalIdLast4: '9201',
            photoUrl: null,
            validUntil: null,
            isActive: true,
            createdAt: daysAgoIso(14),
            updatedAt: daysAgoIso(14),
          });
          db.insertAuthorizedPickup({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: firstChild.id,
            registeredByParentId: parent1User.id,
            fullName: 'Peter Kamau (Driver - Expired)',
            relationship: 'Family Driver',
            phone: '+254733998877',
            nationalIdEncrypted: encryptSecret('22104455', encryptionKey),
            nationalIdLast4: '4455',
            photoUrl: null,
            validUntil: daysAgoIso(2),
            isActive: false,
            createdAt: daysAgoIso(30),
            updatedAt: daysAgoIso(2),
          });
          inserted += 1;
        }
      }

      // 6) Seed School Circulars & Trip Consent Announcements
      const hasAnnouncements = db.tables.announcements.some((a) => a.schoolId === school.id);
      if (!hasAnnouncements) {
        const principal = db.tables.users.find((u) => u.email.endsWith(`@${domain}`));
        const firstGrade = db.tables.gradeLevels.find(
          (g) => g.schoolId === school.id && g.deletedAt === null
        );
        const publishedBy = principal?.id ?? parent1User?.id ?? generateUuid();

        const tripAnn = db.insertAnnouncement({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: null,
          targetGradeId: null,
          title: 'Term 2 Educational Science Museum & National Park Trip Consent',
          body: 'Learners will depart campus at 7:45 AM EAT and return by 4:00 PM EAT. Kindly sign your digital guardian consent below before Friday.',
          category: 'trip_consent',
          requiresAcknowledgment: true,
          consentDeadline: dateYmdOffset(5) + 'T17:00:00Z',
          publishedBy,
          publishedAt: daysAgoIso(3),
          createdAt: daysAgoIso(3),
          updatedAt: daysAgoIso(3),
        });
        db.insertAnnouncement({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campuses[0].id,
          targetGradeId: null,
          title: `${campuses[0].name} Saturday Academic Clinic & Parent Consultation`,
          body: 'Subject teachers will be available from 8:30 AM to 12:30 PM to review mid-term CBC portfolios and progress.',
          category: 'academic',
          requiresAcknowledgment: true,
          consentDeadline: dateYmdOffset(3) + 'T17:00:00Z',
          publishedBy,
          publishedAt: daysAgoIso(2),
          createdAt: daysAgoIso(2),
          updatedAt: daysAgoIso(2),
        });
        if (firstGrade) {
          db.insertAnnouncement({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: null,
            targetGradeId: firstGrade.id,
            title: `${firstGrade.name} Practical Lab Kit Reminder`,
            body: 'Ensure learners bring a labelled clear geometry set and apron for next week’s integrated science practical assessment.',
            category: 'general',
            requiresAcknowledgment: false,
            consentDeadline: null,
            publishedBy,
            publishedAt: daysAgoIso(1),
            createdAt: daysAgoIso(1),
            updatedAt: daysAgoIso(1),
          });
        }

        // Pre-acknowledge one item on second child if parent1 has 2 children to demonstrate status
        if (parent1User) {
          const p1Links = db.tables.parentStudentLinks.filter(
            (l) => l.schoolId === school.id && l.parentUserId === parent1User.id && l.status === 'active'
          );
          if (p1Links[1]) {
            db.upsertAnnouncementAcknowledgment({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              announcementId: tripAnn.id,
              parentUserId: parent1User.id,
              studentId: p1Links[1].studentId,
              consentGranted: true,
              signedByName: parent1User.fullName,
              acknowledgedAt: daysAgoIso(1),
            });
          }
        }
        inserted += 3;
      }
    }
  });

  return inserted;
}
