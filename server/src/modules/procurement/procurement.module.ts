import { Module } from '@nestjs/common';
import { ProcurementPublicController } from './procurement-public.controller.ts';
import { ProcurementController } from './procurement.controller.ts';

@Module({
  controllers: [ProcurementController, ProcurementPublicController],
})
export class ProcurementModule {}
