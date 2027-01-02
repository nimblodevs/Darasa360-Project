import { Module } from '@nestjs/common';
import { CashierController } from './cashier.controller.ts';
import { CashierService } from './cashier.service.ts';
import { CashierRepository } from './cashier.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [CashierController],
  providers: [CashierService, CashierRepository],
  exports: [CashierService],
})
export class CashierModule {}
