import { Module } from '@nestjs/common';
import { StudentsController } from './controllers/students.controller.ts';

@Module({
  controllers: [StudentsController],
})
export class StudentsModule {}
