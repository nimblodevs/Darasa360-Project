import { Controller, Get } from '@nestjs/common';
import { buildOpenApiSpec } from '../modules/openapi/index.ts';

@Controller()
export class SwaggerController {
  @Get('openapi.json')
  openApi() {
    return buildOpenApiSpec();
  }
}
