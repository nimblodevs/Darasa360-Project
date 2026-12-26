import { Module } from '@nestjs/common';
import { UsersController } from './controllers/users.controller.ts';

@Module({
  controllers: [UsersController],
})
export class IdentityModule {}
