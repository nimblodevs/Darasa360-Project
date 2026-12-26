import { Module } from '@nestjs/common';
import { TenancyController } from './controllers/tenancy.controller.ts';

@Module({
  controllers: [TenancyController],
})
export class TenancyModule {}
