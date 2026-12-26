import { Module } from '@nestjs/common';
import { StaffController } from './controllers/staff.controller.ts';

@Module({
  controllers: [StaffController],
})
export class StaffModule {}
