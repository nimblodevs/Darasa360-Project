import { Module } from '@nestjs/common';
import { TimetableController } from './timetable.controller.ts';
import { TimetableService } from './timetable.service.ts';
import { TimetableRepository } from './timetable.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [TimetableController],
  providers: [TimetableService, TimetableRepository],
  exports: [TimetableService],
})
export class TimetableModule {}
