import { Module } from '@nestjs/common';
import { StudentsController } from './students.controller.ts';

@Module({
  controllers: [StudentsController],
})
export class StudentsModule {}
