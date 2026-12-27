import { Module } from '@nestjs/common';
import { SettingsController } from './controllers/settings.controller.ts';

@Module({
  controllers: [SettingsController],
})
export class SettingsModule {}
