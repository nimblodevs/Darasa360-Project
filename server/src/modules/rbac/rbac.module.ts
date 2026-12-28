import { Module } from '@nestjs/common';
import { RbacController } from './rbac.controller.ts';

@Module({
  controllers: [RbacController],
})
export class RbacModule {}
