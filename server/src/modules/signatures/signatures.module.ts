import { Module } from '@nestjs/common';
import { SignaturesController } from './signatures.controller.ts';

@Module({
  controllers: [SignaturesController],
})
export class SignaturesModule {}
