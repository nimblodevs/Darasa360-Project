import { Module } from '@nestjs/common';
import { AdmissionsController } from './admissions.controller.ts';

@Module({
  controllers: [AdmissionsController],
})
export class AdmissionsModule {}
