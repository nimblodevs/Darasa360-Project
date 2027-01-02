import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import type {
  StaffComplianceAlertItemType,
  StaffComplianceAlertRecord,
  StaffDocumentRecord,
} from './staff.types.ts';

const MS_PER_DAY = 86_400_000;

function todayUtcYmd(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function diffDaysYmd(targetYmd: string, baseYmd: string): number {
  const t = Date.parse(`${targetYmd}T00:00:00.000Z`);
  const b = Date.parse(`${baseYmd}T00:00:00.000Z`);
  if (!Number.isFinite(t) || !Number.isFinite(b)) return 9999;
  return Math.round((t - b) / MS_PER_DAY);
}

function docItemTypeAndLabel(doc: StaffDocumentRecord): {
  itemType: StaffComplianceAlertItemType;
  label: string;
} {
  switch (doc.type) {
    case 'GOOD_CONDUCT':
      return { itemType: 'GOOD_CONDUCT', label: 'Certificate of Good Conduct' };
    case 'TSC_CERTIFICATE':
      return { itemType: 'TSC_CERTIFICATE', label: 'TSC Practicing Certificate' };
    case 'WORK_PERMIT':
      return { itemType: 'WORK_PERMIT', label: 'Work Permit' };
    default:
      return { itemType: 'DOCUMENT_EXPIRY', label: doc.name || doc.type };
  }
}

export interface ComplianceAlertScanResult {
  scannedStaffCount: number;
  alertsCount: number;
  expiredCount: number;
  expiringSoonCount: number;
  windowDays: number;
  checkedAt: string;
}

/**
 * Automated background worker that checks active staff profiles for expiring
 * Certificates of Good Conduct, TSC Practicing Certificates, Work Permits,
 * Contract End Dates, and Probation End Dates (30-day default advance window).
 */
export class ComplianceAlertsWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly db: DarasaDatabase) {}

  private get alertStore(): StaffComplianceAlertRecord[] {
    const tables = this.db.tables as { staffComplianceAlerts?: StaffComplianceAlertRecord[] };
    if (!Array.isArray(tables.staffComplianceAlerts)) {
      tables.staffComplianceAlerts = [];
    }
    return tables.staffComplianceAlerts;
  }

  public startScheduler(intervalMs = 6 * 60 * 60 * 1000): void {
    if (this.timer) return;
    this.startupTimer = setTimeout(() => {
      try {
        this.runScan(undefined, 30);
      } catch {
        // Ignore background scan errors on startup
      }
    }, 8_000);
    this.startupTimer.unref?.();

    this.timer = setInterval(() => {
      try {
        this.runScan(undefined, 30);
      } catch {
        // Keep interval alive
      }
    }, intervalMs);
    this.timer.unref?.();
  }

  public stopScheduler(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public runScan(schoolIdFilter?: string, windowDays = 30, now: Date = new Date()): ComplianceAlertScanResult {
    const baseYmd = todayUtcYmd(now);
    const nowIso = now.toISOString();
    const safeWindow = Math.max(1, Math.min(180, Math.round(windowDays)));

    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: null, systemBypass: true },
      () => {
        const campusNameById = new Map(
          this.db.tables.campuses
            .filter((c) => c.deletedAt === null)
            .map((c) => [c.id, c.name])
        );

        const activeStaff = this.db.tables.staffProfiles.filter((s) => {
          if (s.deletedAt !== null || s.status === 'INACTIVE') return false;
          if (schoolIdFilter && s.schoolId !== schoolIdFilter) return false;
          return true;
        });

        const existingByKey = new Map(this.alertStore.map((a) => [a.dedupeKey, a]));
        const retained = this.alertStore.filter((a) =>
          schoolIdFilter ? a.schoolId !== schoolIdFilter : false
        );

        let expiredCount = 0;
        let expiringSoonCount = 0;
        const fresh: StaffComplianceAlertRecord[] = [];

        const pushIfDue = (input: {
          organizationId: string;
          schoolId: string;
          campusId: string;
          staffId: string;
          staffNumber: string;
          staffName: string;
          designation: string;
          itemType: StaffComplianceAlertItemType;
          label: string;
          dueDate: string;
          documentId?: string | null;
        }) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return;
          const daysRemaining = diffDaysYmd(input.dueDate, baseYmd);
          if (daysRemaining > safeWindow) return;
          const severity = daysRemaining < 0 ? 'EXPIRED' : 'EXPIRING_SOON';
          if (severity === 'EXPIRED') expiredCount += 1;
          else expiringSoonCount += 1;
          const dedupeKey = `${input.schoolId}:${input.staffId}:${input.itemType}:${input.documentId ?? 'profile'}:${input.dueDate}`;
          const prev = existingByKey.get(dedupeKey);
          fresh.push({
            id: prev?.id ?? generateUuid(),
            dedupeKey,
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId: input.campusId,
            campusName: campusNameById.get(input.campusId) ?? 'Campus',
            staffId: input.staffId,
            staffNumber: input.staffNumber,
            staffName: input.staffName,
            designation: input.designation,
            itemType: input.itemType,
            label: input.label,
            dueDate: input.dueDate,
            daysRemaining,
            severity,
            documentId: input.documentId ?? null,
            detectedAt: prev?.detectedAt ?? nowIso,
            lastCheckedAt: nowIso,
          });
        };

        for (const s of activeStaff) {
          if (s.contractEndDate) {
            pushIfDue({
              organizationId: s.organizationId,
              schoolId: s.schoolId,
              campusId: s.campusId,
              staffId: s.id,
              staffNumber: s.staffNumber,
              staffName: s.fullName,
              designation: s.designation,
              itemType: 'CONTRACT_END',
              label: 'Employment Contract End',
              dueDate: s.contractEndDate,
            });
          }
          if (s.probationEndDate) {
            pushIfDue({
              organizationId: s.organizationId,
              schoolId: s.schoolId,
              campusId: s.campusId,
              staffId: s.id,
              staffNumber: s.staffNumber,
              staffName: s.fullName,
              designation: s.designation,
              itemType: 'PROBATION_END',
              label: 'Probation Period End',
              dueDate: s.probationEndDate,
            });
          }
          for (const doc of s.documents ?? []) {
            if (!doc.expiresAt) continue;
            const { itemType, label } = docItemTypeAndLabel(doc);
            pushIfDue({
              organizationId: s.organizationId,
              schoolId: s.schoolId,
              campusId: s.campusId,
              staffId: s.id,
              staffNumber: s.staffNumber,
              staffName: s.fullName,
              designation: s.designation,
              itemType,
              label,
              dueDate: doc.expiresAt,
              documentId: doc.id,
            });
          }
        }

        fresh.sort((a, b) => a.daysRemaining - b.daysRemaining || a.staffName.localeCompare(b.staffName));
        const tables = this.db.tables as { staffComplianceAlerts?: StaffComplianceAlertRecord[] };
        tables.staffComplianceAlerts = [...retained, ...fresh];
        this.db.flushStaffState();

        return {
          scannedStaffCount: activeStaff.length,
          alertsCount: fresh.length,
          expiredCount,
          expiringSoonCount,
          windowDays: safeWindow,
          checkedAt: nowIso,
        };
      }
    );
  }

  public listAlerts(
    schoolId: string,
    allowedCampusIds: string[] | null,
    windowDays = 30
  ): StaffComplianceAlertRecord[] {
    const safeWindow = Math.max(1, Math.min(180, Math.round(windowDays)));
    this.runScan(schoolId, safeWindow);
    return this.alertStore
      .filter((a) => a.schoolId === schoolId)
      .filter((a) => allowedCampusIds === null || allowedCampusIds.includes(a.campusId))
      .sort((a, b) => a.daysRemaining - b.daysRemaining || a.staffName.localeCompare(b.staffName));
  }
}
