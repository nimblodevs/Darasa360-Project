import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { TOKENS } from '../../common/constants/tokens.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import {
  analyticsOverviewQuerySchema,
  classWorkloadQuerySchema,
  updateAssignmentSettingsSchema,
  workloadCheckQuerySchema,
} from './assignments.validation.ts';
import type { AssignmentsAnalyticsService } from './analytics.service.ts';
import type { AssignmentSettingsService } from './settings.service.ts';

@Controller('v1')
@UseGuards(JwtAuthGuard)
export class AnalyticsController {
  constructor(
    @Inject(TOKENS.ASSIGNMENT_SETTINGS) private readonly settings: AssignmentSettingsService,
    @Inject(TOKENS.ASSIGNMENT_ANALYTICS) private readonly analytics: AssignmentsAnalyticsService
  ) {}

  @Get('assignments/settings')
  getSettings(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { settings: this.settings.getSettings(ctx) };
  }

  @Patch('assignments/settings')
  updateSettings(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = updateAssignmentSettingsSchema.parse(rawBody ?? {});
    return { settings: this.settings.updateSettings(ctx, body) };
  }

  @Get('assignments/workload-check')
  checkWorkload(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = workloadCheckQuerySchema.parse(rawQuery ?? {});
    return this.analytics.checkWorkload(ctx, query);
  }

  @Get('assignments/analytics/overview')
  getOverview(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = analyticsOverviewQuerySchema.parse(rawQuery ?? {});
    return this.analytics.getOverview(ctx, query);
  }

  @Get('assignments/analytics/class-workload')
  getClassWorkload(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = classWorkloadQuerySchema.parse(rawQuery ?? {});
    return this.analytics.getClassWorkload(ctx, query);
  }
}
