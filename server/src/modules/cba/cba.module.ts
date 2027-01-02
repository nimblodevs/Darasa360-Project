import { Module } from '@nestjs/common';
import { CbaController } from './cba.controller.ts';
import { CbaService } from './cba.service.ts';
import { CbaRepository } from './cba.repository.ts';
import { DatabaseModule } from '../../database/database.module.ts';

@Module({
  imports: [DatabaseModule],
  controllers: [CbaController],
  providers: [CbaService, CbaRepository],
  exports: [CbaService],
})
export class CbaModule {}
