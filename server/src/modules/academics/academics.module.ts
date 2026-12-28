import { Module } from '@nestjs/common';
import { AcademicsController } from './academics.controller.ts';

@Module({
  controllers: [AcademicsController],
})
export class AcademicsModule {}
