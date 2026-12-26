import { Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller.ts';

@Module({
  controllers: [AuthController],
})
export class AuthModule {}
