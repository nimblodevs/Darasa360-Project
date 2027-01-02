import { Module } from '@nestjs/common';
import { ClearanceController } from './clearance.controller.ts';
import { ClearanceService } from './clearance.service.ts';
import { ClearanceRepository } from './clearance.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [ClearanceController],
  providers: [ClearanceService, ClearanceRepository],
  exports: [ClearanceService],
})
export class ClearanceModule {}
