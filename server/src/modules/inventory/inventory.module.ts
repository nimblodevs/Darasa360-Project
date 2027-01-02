import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller.ts';

@Module({
  controllers: [InventoryController],
})
export class InventoryModule {}
