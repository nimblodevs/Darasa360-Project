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

      // Ensure parent2 and parent3 portal accounts + guardian records + student links exist
      const parentRole = db.tables.roles.find((r) => r.key === 'parent');
      const seededParentSpecs = [
        {
          email: `parent2@${domain}`,
          fullName:
            school.code === 'ARA'
              ? 'Daniel Odhiambo'
              : school.code === 'GWP'
                ? 'Esther Wanjiru'
                : 'Hassan Abdullahi',
          phone: '+254722814390',
          nationalId: '28194052',
          preferredLanguage: 'en' as const,
          studentOffset: 2,
          relationship: 'father' as const,
          canViewFinance: true,
        },
        {
          email: `parent3@${domain}`,
          fullName:
            school.code === 'ARA'
              ? 'Miriam Chepkoech'
              : school.code === 'GWP'
                ? 'George Muthomi'
                : 'Lilian Akinyi',
          phone: '+254718903412',
          nationalId: '30491827',
          preferredLanguage: 'sw' as const,
          studentOffset: 3,
          relationship: 'guardian' as const,
          canViewFinance: false,
        },
      ];

      const activeStudents = db.tables.students.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE'
      );

      for (const spec of seededParentSpecs) {
        let pUser = db.tables.users.find(
          (u) => u.email.toLowerCase() === spec.email.toLowerCase() && u.deletedAt === null
        );
        if (!pUser) {
          pUser = db.insertUser({
            id: generateUuid(),
            email: spec.email,
            passwordHash: demoPasswordHash,
            fullName: spec.fullName,
            status: 'ACTIVE',
            isPlatformAdmin: false,
            emailVerified: true,
            emailVerifiedAt: daysAgoIso(25),
            emailVerificationTokenHash: null,
            emailVerificationExpiresAt: null,
            twoFactorEnabled: false,
            twoFactorMethod: null,
            twoFactorSecretEncrypted: null,
            twoFactorEmailOtpHash: null,
            twoFactorEmailOtpExpiresAt: null,
            twoFactorRecoveryCodesHash: [],
            createdAt: daysAgoIso(25),
            updatedAt: daysAgoIso(25),
            deletedAt: null,
          });
          inserted += 1;
        }
        if (parentRole) {
          const hasParentMem = db.tables.schoolMemberships.some(
            (m) => m.schoolId === school.id && m.userId === pUser!.id && m.deletedAt === null
          );
          if (!hasParentMem) {
            const mem = db.insertSchoolMembership({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              userId: pUser.id,
              scope: 'SCHOOL',
              status: 'ACTIVE',
              createdAt: daysAgoIso(25),
              updatedAt: daysAgoIso(25),
              deletedAt: null,
            });
            db.insertMembershipRole({
              id: generateUuid(),
              schoolMembershipId: mem.id,
              roleId: parentRole.id,
              grantedBy: null,
              grantedAt: daysAgoIso(25),
            });
            inserted += 1;
          }
        }
        if (
          !db.tables.parentProfiles.some(
            (p) => p.schoolId === school.id && p.userId === pUser!.id
          )
        ) {
          db.upsertParentProfile({
            userId: pUser.id,
            schoolId: school.id,
            organizationId: school.organizationId,
            nationalIdEncrypted: encryptSecret(spec.nationalId, encryptionKey),
            preferredLanguage: spec.preferredLanguage,
            notificationPreferences: {
              sms: true,
              push: true,
              email: true,
              quietHours: false,
            },
            createdAt: daysAgoIso(20),
            updatedAt: nowIso,
          });
          inserted += 1;
        }
        const targetStu =
          activeStudents[spec.studentOffset % Math.max(1, activeStudents.length)];
        if (
          targetStu &&
          !db.tables.parentStudentLinks.some(
            (l) =>
              l.schoolId === school.id &&
              l.parentUserId === pUser!.id &&
              l.studentId === targetStu.id
          )
        ) {
          db.insertParentStudentLink({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            parentUserId: pUser.id,
            studentId: targetStu.id,
            relationship: spec.relationship,
            isPrimaryContact: true,
            canViewAcademics: true,
            canViewFinance: spec.canViewFinance,
            isAuthorizedPickup: true,
            status: 'active',
            linkedBy: null,
            verifiedAt: daysAgoIso(18),
            createdAt: daysAgoIso(18),
            updatedAt: nowIso,
          });
          inserted += 1;
        }
        let guardianRec = db.tables.guardians.find(
          (g) =>
            g.schoolId === school.id &&
            g.deletedAt === null &&
            (g.userId === pUser!.id || g.email?.toLowerCase() === spec.email.toLowerCase())
        );
        if (!guardianRec) {
          guardianRec = db.insertGuardian({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            userId: pUser.id,
            fullName: spec.fullName,
            phone: spec.phone,
            email: spec.email,
            nationalIdNumber: spec.nationalId,
            occupation: spec.relationship === 'father' ? 'Civil Engineer' : 'Pharmacist',
            createdAt: daysAgoIso(20),
            updatedAt: nowIso,
            deletedAt: null,
          });
          inserted += 1;
        }
        if (
          targetStu &&
          !db.tables.studentGuardians.some(
            (sg) =>
              sg.schoolId === school.id &&
              sg.studentId === targetStu.id &&
              sg.guardianId === guardianRec!.id &&
              sg.deletedAt === null
          )
        ) {
          db.insertStudentGuardian({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: targetStu.id,
            guardianId: guardianRec.id,
            relationship: spec.relationship === 'father' ? 'FATHER' : 'GUARDIAN',
            isPrimary: true,
            isEmergencyContact: true,
            createdAt: daysAgoIso(20),
            deletedAt: null,
          });
          inserted += 1;
        }
      }

      // Ensure parent1 has at least 2 active linked children (siblings — multi-campus when school has 2+ campuses)
      const parent1User = db.tables.users.find(
        (u) => u.email.toLowerCase() === `parent1@${domain}` && u.deletedAt === null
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

      // 5) Seed Leave Requests & Authorized Pickups across multiple linked parents & children
      const schoolLinks = db.tables.parentStudentLinks.filter(
        (l) => l.schoolId === school.id && l.status === 'active'
      );
      const staffReviewer = db.tables.users.find(
        (u) =>
          (u.email.toLowerCase().includes('principal@') ||
            u.email.toLowerCase().includes('campus@')) &&
          u.email.toLowerCase().endsWith(`@${domain}`)
      );

      if (schoolLinks.length > 0) {
        const leaveFixtures = [
          {
            linkIdx: 0,
            leaveType: 'early_pickup' as const,
            startOffset: 1,
            endOffset: 1,
            reason: 'Dental clinic follow-up at 2:30 PM in Westlands.',
            status: 'pending' as const,
            reviewNotes: null,
            daysAgo: 1,
          },
          {
            linkIdx: 1,
            leaveType: 'sick_leave' as const,
            startOffset: 0,
            endOffset: 1,
            reason: 'Mild fever and pediatric checkup requested by guardian.',
            status: 'pending' as const,
            reviewNotes: null,
            daysAgo: 0,
          },
          {
            linkIdx: 2,
            leaveType: 'family_event' as const,
            startOffset: 4,
            endOffset: 5,
            reason: 'Attending elder sister university graduation ceremony in Eldoret.',
            status: 'approved' as const,
            reviewNotes: 'Approved by Dean of Students; catch-up notes assigned via portal.',
            daysAgo: 3,
          },
          {
            linkIdx: 0,
            leaveType: 'sick_leave' as const,
            startOffset: -6,
            endOffset: -5,
            reason: 'Scheduled orthodontic brace adjustment and recovery.',
            status: 'approved' as const,
            reviewNotes: 'Medical appointment verified with school nurse.',
            daysAgo: 7,
          },
          {
            linkIdx: 3,
            leaveType: 'other' as const,
            startOffset: 2,
            endOffset: 6,
            reason: 'Extended mid-week travel during continuous assessment week.',
            status: 'rejected' as const,
            reviewNotes: 'Kindly reschedule outside scheduled assessment week unless urgent.',
            daysAgo: 2,
          },
        ];

        for (const lf of leaveFixtures) {
          const link = schoolLinks[lf.linkIdx % schoolLinks.length];
          const stu = db.tables.students.find((s) => s.id === link.studentId);
          if (!stu) continue;
          const dup = db.tables.parentLeaveRequests.some(
            (lr) =>
              lr.schoolId === school.id &&
              lr.studentId === stu.id &&
              lr.reason === lf.reason
          );
          if (dup) continue;
          db.insertParentLeaveRequest({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: stu.campusId,
            studentId: stu.id,
            parentUserId: link.parentUserId,
            leaveType: lf.leaveType,
            startDate: dateYmdOffset(lf.startOffset),
            endDate: dateYmdOffset(lf.endOffset),
            reason: lf.reason,
            attachmentUrl: null,
            status: lf.status,
            reviewedBy: lf.status === 'pending' ? null : staffReviewer?.id ?? null,
            reviewedAt: lf.status === 'pending' ? null : daysAgoIso(Math.max(0, lf.daysAgo - 1)),
            reviewNotes: lf.reviewNotes,
            createdAt: daysAgoIso(lf.daysAgo),
            updatedAt: daysAgoIso(lf.daysAgo),
          });
          inserted += 1;
        }

        const pickupFixtures = [
          {
            linkIdx: 0,
            fullName: 'Beatrice Wambui',
            relationship: 'Aunt',
            phone: '+254712345678',
            nid: '31849201',
            validUntil: null,
            isActive: true,
            daysAgo: 14,
          },
          {
            linkIdx: 0,
            fullName: 'Peter Kamau (Driver - Expired)',
            relationship: 'Family Driver',
            phone: '+254733998877',
            nid: '22104455',
            validUntil: daysAgoIso(2),
            isActive: false,
            daysAgo: 30,
          },
          {
            linkIdx: 1,
            fullName: 'Samuel Njoroge',
            relationship: 'Uncle',
            phone: '+254721654987',
            nid: '27410833',
            validUntil: null,
            isActive: true,
            daysAgo: 10,
          },
          {
            linkIdx: 2,
            fullName: 'Mercy Chebet (Carpool)',
            relationship: 'Neighbor / Carpool',
            phone: '+254714887210',
            nid: '34920118',
            validUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            isActive: true,
            daysAgo: 5,
          },
          {
            linkIdx: 3,
            fullName: 'Kelvin Otieno',
            relationship: 'Elder Brother',
            phone: '+254790112233',
            nid: '38219044',
            validUntil: null,
            isActive: true,
            daysAgo: 8,
          },
        ];

        for (const pf of pickupFixtures) {
          const link = schoolLinks[pf.linkIdx % schoolLinks.length];
          const stu = db.tables.students.find((s) => s.id === link.studentId);
          if (!stu) continue;
          const last4 = pf.nid.slice(-4);
          const dup = db.tables.authorizedPickups.some(
            (ap) =>
              ap.schoolId === school.id &&
              ap.studentId === stu.id &&
              ap.nationalIdLast4 === last4
          );
          if (dup) continue;
          db.insertAuthorizedPickup({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: stu.id,
            registeredByParentId: link.parentUserId,
            fullName: pf.fullName,
            relationship: pf.relationship,
            phone: pf.phone,
            nationalIdEncrypted: encryptSecret(pf.nid, encryptionKey),
            nationalIdLast4: last4,
            photoUrl: null,
            validUntil: pf.validUntil,
            isActive: pf.isActive,
            createdAt: daysAgoIso(pf.daysAgo),
            updatedAt: daysAgoIso(pf.daysAgo),
          });
          inserted += 1;
        }
      }

      // 6) Seed School Circulars & Trip Consent Announcements (idempotent by title)
      const principal = db.tables.users.find((u) => u.email.endsWith(`@${domain}`));
      const firstGrade = db.tables.gradeLevels.find(
        (g) => g.schoolId === school.id && g.deletedAt === null
      );
      const publishedBy = principal?.id ?? parent1User?.id ?? generateUuid();

      const circularSpecs = [
        {
          title: 'Term 2 Educational Science Museum & National Park Trip Consent',
          body: 'Learners will depart campus at 7:45 AM EAT and return by 4:00 PM EAT. Kindly sign your digital guardian consent below before Friday.',
          category: 'trip_consent' as const,
          campusId: null,
          targetGradeId: null,
          requiresAcknowledgment: true,
          consentDeadline: dateYmdOffset(5) + 'T17:00:00Z',
          daysAgo: 3,
        },
        {
          title: `${campuses[0].name} Saturday Academic Clinic & Parent Consultation`,
          body: 'Subject teachers will be available from 8:30 AM to 12:30 PM to review mid-term CBC portfolios and progress.',
          category: 'academic' as const,
          campusId: campuses[0].id,
          targetGradeId: null,
          requiresAcknowledgment: true,
          consentDeadline: dateYmdOffset(3) + 'T17:00:00Z',
          daysAgo: 2,
        },
        ...(firstGrade
          ? [
              {
                title: `${firstGrade.name} Practical Lab Kit Reminder`,
                body: 'Ensure learners bring a labelled clear geometry set and apron for next week’s integrated science practical assessment.',
                category: 'general' as const,
                campusId: null,
                targetGradeId: firstGrade.id,
                requiresAcknowledgment: false,
                consentDeadline: null,
                daysAgo: 1,
              },
            ]
          : []),
        {
          title: 'Term 2 Fee Payment & M-Pesa Paybill Schedule Notice',
          body: 'Midterm fee statements are now live in the Parent Portal. Quote your learner admission number as the M-Pesa account reference for instant receipting.',
          category: 'fee_notice' as const,
          campusId: null,
          targetGradeId: null,
          requiresAcknowledgment: false,
          consentDeadline: null,
          daysAgo: 4,
        },
        {
          title: 'Early Afternoon Dismissal Advisory — Inter-School Athletics Traffic',
          body: 'School buses will depart 30 minutes early this Thursday due to municipal road closures around the athletics stadium. Please confirm pickup readiness.',
          category: 'urgent' as const,
          campusId: campuses[0].id,
          targetGradeId: null,
          requiresAcknowledgment: true,
          consentDeadline: dateYmdOffset(2) + 'T14:00:00Z',
          daysAgo: 1,
        },
      ];

      const seededAnnouncements: Array<{ id: string; requiresAcknowledgment: boolean }> = [];
      for (const cs of circularSpecs) {
        let existingAnn = db.tables.announcements.find(
          (a) => a.schoolId === school.id && a.title === cs.title
        );
        if (!existingAnn) {
          existingAnn = db.insertAnnouncement({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: cs.campusId,
            targetGradeId: cs.targetGradeId,
            title: cs.title,
            body: cs.body,
            category: cs.category,
            requiresAcknowledgment: cs.requiresAcknowledgment,
            consentDeadline: cs.consentDeadline,
            publishedBy,
            publishedAt: daysAgoIso(cs.daysAgo),
            createdAt: daysAgoIso(cs.daysAgo),
            updatedAt: daysAgoIso(cs.daysAgo),
          });
          inserted += 1;
        }
        seededAnnouncements.push({
          id: existingAnn.id,
          requiresAcknowledgment: existingAnn.requiresAcknowledgment,
        });
      }

      // Seed consent acknowledgments across multiple parents & students
      const consentAnns = seededAnnouncements.filter((a) => a.requiresAcknowledgment);
      if (consentAnns.length > 0 && schoolLinks.length > 0) {
        const ackTargets = [
          { annIdx: 0, linkIdx: 1, consentGranted: true },
          { annIdx: 0, linkIdx: 2, consentGranted: true },
          { annIdx: 0, linkIdx: 3, consentGranted: false },
          { annIdx: 1, linkIdx: 0, consentGranted: true },
          { annIdx: 1, linkIdx: 2, consentGranted: true },
          { annIdx: 2, linkIdx: 1, consentGranted: true },
        ];
        for (const t of ackTargets) {
          const ann = consentAnns[t.annIdx % consentAnns.length];
          const link = schoolLinks[t.linkIdx % schoolLinks.length];
          const pUser = db.tables.users.find((u) => u.id === link.parentUserId);
          if (!pUser) continue;
          const existsAck = db.tables.announcementAcknowledgments.some(
            (ack) =>
              ack.schoolId === school.id &&
              ack.announcementId === ann.id &&
              ack.parentUserId === pUser.id &&
              ack.studentId === link.studentId
          );
          if (!existsAck) {
            db.upsertAnnouncementAcknowledgment({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              announcementId: ann.id,
              parentUserId: pUser.id,
              studentId: link.studentId,
              consentGranted: t.consentGranted,
              signedByName: pUser.fullName,
              acknowledgedAt: daysAgoIso(1),
            });
            inserted += 1;
          }
        }
      }
    }
  });

  return inserted;
}
