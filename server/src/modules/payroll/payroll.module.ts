import { Module } from '@nestjs/common';
import { PayrollController, PublicPayrollController } from './payroll.controller.ts';

@Module({
  controllers: [PayrollController, PublicPayrollController],
})
export class PayrollModule {}
