import { Module } from '@nestjs/common';
import { TransportController } from './transport.controller.ts';

@Module({
  controllers: [TransportController],
})
export class TransportModule {}
