import { Controller, Get } from '@nestjs/common';
import { buildOpenApiSpec } from '../modules/openapi/public.ts';

@Controller()
export class SwaggerController {
  @Get('openapi.json')
  openApi() {
    return buildOpenApiSpec();
  }
}
