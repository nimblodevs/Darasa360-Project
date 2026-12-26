import { Module } from '@nestjs/common';
import { RbacController } from './controllers/rbac.controller.ts';

@Module({
  controllers: [RbacController],
})
export class RbacModule {}
