import { Module } from '@nestjs/common';
import { ParentController } from './parent.controller.ts';

@Module({
  controllers: [ParentController],
})
export class ParentModule {}
