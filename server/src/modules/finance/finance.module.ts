import { Module } from '@nestjs/common';
import { FinanceController, FinancePublicController } from './finance.controller.ts';

@Module({
  controllers: [FinancePublicController, FinanceController],
})
export class FinanceModule {}
