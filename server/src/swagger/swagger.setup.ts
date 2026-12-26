import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { buildOpenApiSpec } from '../modules/openapi/public.ts';

export function setupSwagger(app: NestFastifyApplication): void {
  const openApiDocument = buildOpenApiSpec() as unknown as OpenAPIObject;
  SwaggerModule.setup('api/docs', app, openApiDocument, {
    customSiteTitle: 'Darasa360 API Docs — Swagger UI',
    swaggerOptions: {
      persistAuthorization: true,
      filter: true,
      displayRequestDuration: true,
      docExpansion: 'list',
    },
    customCss: `
      .swagger-ui .topbar { display: none; }
      .swagger-ui .info { margin: 20px 0 16px; }
      .swagger-ui .info .title { font-family: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif; color: #0f172a; }
      .swagger-ui .btn.authorize { border-color: #228B22; color: #228B22; }
      .swagger-ui .btn.authorize svg { fill: #228B22; }
      .swagger-ui .btn.execute { background-color: #228B22; border-color: #228B22; }
      .swagger-ui .btn.execute:hover { background-color: #1B6E1B; border-color: #1B6E1B; }
      .swagger-ui .scheme-container { box-shadow: none; border-bottom: 1px solid #e2e8f0; padding: 14px 0; }
    `,
  });
}
