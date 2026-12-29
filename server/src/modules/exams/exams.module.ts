import { Module } from '@nestjs/common';
import { ExamsController, PublicExamsController } from './exams.controller.ts';

@Module({
  controllers: [ExamsController, PublicExamsController],
})
export class ExamsModule {}
