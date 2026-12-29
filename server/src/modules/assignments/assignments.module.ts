import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.ts';
import { AssignmentsController } from './assignments.controller.ts';
import { SubmissionsController } from './submissions.controller.ts';

@Module({
  // Register static-route controllers before AssignmentsController so :id routes never shadow static paths.
  controllers: [AnalyticsController, SubmissionsController, AssignmentsController],
})
export class AssignmentsModule {}
