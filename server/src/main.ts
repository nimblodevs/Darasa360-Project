import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.ts';
import { ApiError, formatErrorEnvelope } from './common/errors/app-error.ts';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.ts';
import { CorrelationIdInterceptor } from './common/interceptors/correlation-id.interceptor.ts';
import { resolveCorrelationId } from './common/logging/pino.config.ts';
import type { AuthFastifyRequest } from './common/utils/http.helpers.ts';
import { createDarasaRuntime } from './core/core.module.ts';
import { generateUuid } from './core/crypto.ts';
import { setupSwagger } from './swagger/swagger.setup.ts';

const srcDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(srcDir, '..');
const rootDir = path.resolve(serverDir, '..');
const clientDir = path.resolve(rootDir, 'client');

dotenv.config({ path: path.resolve(rootDir, '.env') });
dotenv.config({ path: path.resolve(serverDir, '.env') });

type MiddieHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  next: (err?: unknown) => void
) => void;

type ViteCreateServer = (config?: {
  configFile?: string;
  server?: { middlewareMode?: boolean };
  appType?: 'spa' | 'mpa' | 'custom';
}) => Promise<{ middlewares: MiddieHandler }>;

async function loadClientViteCreateServer(): Promise<ViteCreateServer> {
  const clientRequire = createRequire(path.resolve(clientDir, 'package.json'));
  const vitePath = clientRequire.resolve('vite');
  const viteModule = (await import(pathToFileURL(vitePath).href)) as {
    createServer: ViteCreateServer;
  };
  return viteModule.createServer;
}

export async function createDarasaNestApp(): Promise<NestFastifyApplication> {
  const runtime = createDarasaRuntime();
  const cfg = runtime.config.get();
  const isProd = cfg.nodeEnv === 'production';

  const adapter = new FastifyAdapter({
    bodyLimit: 24 * 1024 * 1024,
    trustProxy: true,
    logger: false,
    disableRequestLogging: true,
    requestIdHeader: 'x-correlation-id',
    genReqId: resolveCorrelationId,
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(runtime),
    adapter,
    { bufferLogs: true }
  );

  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new CorrelationIdInterceptor());

  // Official NestJS CORS integration (delegates to @fastify/cors on FastifyAdapter)
  // Explicit origin allowlist only — never wildcard on authenticated APIs.
  app.enableCors({
    origin: cfg.corsOrigins.length > 0 ? cfg.corsOrigins : false,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'x-darasa-context', 'x-correlation-id'],
    credentials: false,
  });

  const fastify = app.getHttpAdapter().getInstance();

  // Official @fastify/helmet plugin (iframe-safe: frameguard disabled; CSP disabled for Vite/Swagger UI)
  await fastify.register(fastifyHelmet, {
    frameguard: false,
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  // Propagate native Fastify req.id as x-correlation-id + Permissions-Policy + deferred 501 routes
  fastify.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const authReq = req as AuthFastifyRequest;
    const correlationId = typeof req.id === 'string' && req.id ? req.id : generateUuid();
    authReq.correlationId = correlationId;

    reply.raw.setHeader('x-correlation-id', correlationId);
    reply.raw.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0] || '';
    if (pathname === '/api/v1/finance' || pathname.startsWith('/api/v1/finance/')) {
      reply
        .code(501)
        .send(
          formatErrorEnvelope(
            new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 5 per Darasa360 roadmap.'),
            correlationId
          )
        );
      return;
    }
    if (pathname === '/api/v1/attendance' || pathname.startsWith('/api/v1/attendance/')) {
      reply
        .code(501)
        .send(
          formatErrorEnvelope(
            new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 6 per Darasa360 roadmap.'),
            correlationId
          )
        );
      return;
    }
  });

  // Interactive Swagger UI documentation served via @nestjs/swagger + Fastify
  setupSwagger(app);

  // Attach Vite dev middleware or production static assets before app.init() boots Fastify
  if (!isProd) {
    const createViteServer = await loadClientViteCreateServer();
    const vite = await createViteServer({
      configFile: path.resolve(clientDir, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });

    const withMiddie = fastify as typeof fastify & { use: (fn: MiddieHandler) => void };
    withMiddie.use((req, res, next) => {
      const url = req.url || '';
      if (url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')) {
        next();
        return;
      }
      vite.middlewares(req, res, next);
    });
  } else {
    const distDir = path.resolve(clientDir, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(distDir)) {
      await fastify.register(fastifyStatic, {
        root: distDir,
        wildcard: false,
        decorateReply: false,
      });

      fastify.setNotFoundHandler((req, reply) => {
        const authReq = req as AuthFastifyRequest;
        const url = req.url || '';
        const pathname = url.split('?')[0] || '';
        if (pathname === '/api' || pathname.startsWith('/api/')) {
          reply
            .code(404)
            .send(
              formatErrorEnvelope(
                new ApiError(404, 'NOT_FOUND', 'API endpoint not found.'),
                authReq.correlationId ?? 'unknown'
              )
            );
          return;
        }
        if (req.method === 'GET' && fs.existsSync(indexHtmlPath)) {
          reply.type('text/html; charset=utf-8').send(fs.readFileSync(indexHtmlPath, 'utf8'));
          return;
        }
        reply.code(404).send('Not Found');
      });
    }
  }

  await app.init();
  return app;
}

async function bootstrap() {
  const port = Number(process.env.PORT || 3000);
  const app = await createDarasaNestApp();
  await app.listen(port, '0.0.0.0');
  app.get(Logger).log(`Darasa360 NestJS + Fastify server listening on http://0.0.0.0:${port}`);
}

bootstrap().catch((err) => {
  console.error('Failed to start Darasa360 server:', err);
  process.exit(1);
});
