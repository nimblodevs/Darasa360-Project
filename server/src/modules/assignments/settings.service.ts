import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import {
  assertCanManageAssignments,
  assertCanUpdateSettings,
  requireSchoolTenantContext,
} from './assignments.policy.ts';
import type { AssignmentSettingsRecord } from './assignments.types.ts';
import type { UpdateAssignmentSettingsInput } from './assignments.validation.ts';

export const DEFAULT_ASSIGNMENT_SETTINGS = {
  maxDailyAssignmentsPerClass: 3,
  maxUploadSizeMb: 10,
  defaultAllowLate: true,
  reminderHoursBeforeDue: 24,
  notifyParentsOnPublish: true,
  notifyParentsOnOverdue: true,
  quietHoursStart: '20:00',
  quietHoursEnd: '06:30',
} as const;

export class AssignmentSettingsService {
  constructor(private readonly db: DarasaDatabase) {}

  public getOrDefault(schoolId: string, organizationId: string): AssignmentSettingsRecord {
    const existing = this.db.tables.assignmentSettings.find(
      (s) => s.schoolId === schoolId && s.organizationId === organizationId
    );
    if (existing) {
      return { ...existing };
    }
    return {
      schoolId,
      organizationId,
      maxDailyAssignmentsPerClass: DEFAULT_ASSIGNMENT_SETTINGS.maxDailyAssignmentsPerClass,
      maxUploadSizeMb: DEFAULT_ASSIGNMENT_SETTINGS.maxUploadSizeMb,
      defaultAllowLate: DEFAULT_ASSIGNMENT_SETTINGS.defaultAllowLate,
      reminderHoursBeforeDue: DEFAULT_ASSIGNMENT_SETTINGS.reminderHoursBeforeDue,
      notifyParentsOnPublish: DEFAULT_ASSIGNMENT_SETTINGS.notifyParentsOnPublish,
      notifyParentsOnOverdue: DEFAULT_ASSIGNMENT_SETTINGS.notifyParentsOnOverdue,
      quietHoursStart: DEFAULT_ASSIGNMENT_SETTINGS.quietHoursStart,
      quietHoursEnd: DEFAULT_ASSIGNMENT_SETTINGS.quietHoursEnd,
      updatedBy: null,
      updatedAt: new Date(0).toISOString(),
    };
  }

  public getSettings(ctx: RequestAuthContext): AssignmentSettingsRecord {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);
    return this.getOrDefault(scope.schoolId, scope.organizationId);
  }

  public updateSettings(
    ctx: RequestAuthContext,
    input: UpdateAssignmentSettingsInput
  ): AssignmentSettingsRecord {
    const scope = requireSchoolTenantContext(ctx);
    assertCanUpdateSettings(scope);

    const current = this.getOrDefault(scope.schoolId, scope.organizationId);
    const next: AssignmentSettingsRecord = {
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      maxDailyAssignmentsPerClass:
        input.maxDailyAssignmentsPerClass ?? current.maxDailyAssignmentsPerClass,
      maxUploadSizeMb: input.maxUploadSizeMb ?? current.maxUploadSizeMb,
      defaultAllowLate: input.defaultAllowLate ?? current.defaultAllowLate,
      reminderHoursBeforeDue: input.reminderHoursBeforeDue ?? current.reminderHoursBeforeDue,
      notifyParentsOnPublish: input.notifyParentsOnPublish ?? current.notifyParentsOnPublish,
      notifyParentsOnOverdue: input.notifyParentsOnOverdue ?? current.notifyParentsOnOverdue,
      quietHoursStart:
        input.quietHoursStart !== undefined ? input.quietHoursStart : current.quietHoursStart,
      quietHoursEnd:
        input.quietHoursEnd !== undefined ? input.quietHoursEnd : current.quietHoursEnd,
      updatedBy: scope.userId,
      updatedAt: new Date().toISOString(),
    };

    return this.db.upsertAssignmentSettings(next);
  }
}
