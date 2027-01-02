import { Module } from '@nestjs/common';
import { PromissoryController } from './promissory.controller.ts';
import { PromissoryService } from './promissory.service.ts';
import { PromissoryRepository } from './promissory.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [PromissoryController],
  providers: [PromissoryService, PromissoryRepository],
  exports: [PromissoryService],
})
export class PromissoryModule {}
