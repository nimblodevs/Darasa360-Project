import { Module } from '@nestjs/common';
import { AcademicsController } from './controllers/academics.controller.ts';

@Module({
  controllers: [AcademicsController],
})
export class AcademicsModule {}
