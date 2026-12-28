import { Module } from '@nestjs/common';
import { UsersController } from './identity.controller.ts';

@Module({
  controllers: [UsersController],
})
export class IdentityModule {}
