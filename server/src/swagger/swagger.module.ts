import { Module } from '@nestjs/common';
import { SwaggerController } from './swagger.controller.ts';

@Module({
  controllers: [SwaggerController],
})
export class SwaggerModuleConfig {}
