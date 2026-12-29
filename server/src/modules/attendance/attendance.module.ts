import { Module } from '@nestjs/common';
import { AttendanceController } from './attendance.controller.ts';

@Module({
  controllers: [AttendanceController],
})
export class AttendanceModule {}
