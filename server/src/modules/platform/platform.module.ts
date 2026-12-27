import { Module } from '@nestjs/common';
import { PlatformController } from './controllers/platform.controller.ts';

@Module({
  controllers: [PlatformController],
})
export class PlatformModule {}
