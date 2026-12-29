import 'reflect-metadata';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LogController } from 'fastify';
import dotenv from 'dotenv';
import type { LoggerService } from '@nestjs/common';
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
import { RequestIdInterceptor } from './common/interceptors/request-id.interceptor.ts';
import { resolveRequestId } from './common/logging/pino.config.ts';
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

export async function createDarasaNestApp(): Promise<NestFastifyApplication> {
  const runtime = createDarasaRuntime();
  const cfg = runtime.config.get();
  const isProd = cfg.nodeEnv === 'production';

  const adapter = new FastifyAdapter({
    bodyLimit: 24 * 1024 * 1024,
    trustProxy: isProd ? [] : true,
    logger: false,
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: 'x-request-id',
    genReqId: resolveRequestId,
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(runtime),
    adapter,
    { bufferLogs: true }
  );

  const pinoLogger = app.get(Logger);
  const suppressedStartupContexts = new Set(['InstanceLoader', 'RoutesResolver', 'RouterExplorer']);
  const nestLogger: LoggerService = {
    log(message, ...optionalParams) {
      const context = optionalParams.at(-1);
      if (typeof context === 'string' && suppressedStartupContexts.has(context)) return;
      pinoLogger.log(message, ...optionalParams);
    },
    error: (message, ...optionalParams) => pinoLogger.error(message, ...optionalParams),
    warn: (message, ...optionalParams) => pinoLogger.warn(message, ...optionalParams),
    debug: (message, ...optionalParams) => pinoLogger.debug(message, ...optionalParams),
    verbose: (message, ...optionalParams) => pinoLogger.verbose(message, ...optionalParams),
    fatal: (message, ...optionalParams) => pinoLogger.fatal(message, ...optionalParams),
  };
  app.useLogger(nestLogger);
  const startupLogger = app.get(Logger);
  if (runtime.postgres) {
    try {
      await runtime.postgres.healthCheck();
      const appliedMigrations = await runtime.postgres.migrate();
      startupLogger.log('Database connected successfully; PostgreSQL migrations are current.', 'Bootstrap');
      if (appliedMigrations.length > 0) {
        startupLogger.log(`Applied database migrations: ${appliedMigrations.join(', ')}`, 'Bootstrap');
      }
      startupLogger.warn(
        'Application services still use the legacy JSON data store; PostgreSQL is currently used for migrations and readiness.',
        'Bootstrap'
      );
    } catch (err) {
      if (isProd) {
        throw err;
      }
      await runtime.postgres.markUnavailable();
      startupLogger.log(
        'PostgreSQL is not reachable in this environment; using built-in JSON store.',
        'Bootstrap'
      );
    }
  } else {
    startupLogger.log('PostgreSQL is not configured; using built-in JSON store.', 'Bootstrap');
  }

  if (cfg.smtp.configured) {
    startupLogger.log(
      'Email is configured; SMTP credentials are present. Delivery is verified when mail is sent.',
      'Bootstrap'
    );
  } else {
    startupLogger.warn('Email is not configured; outbound email is disabled.', 'Bootstrap');
  }
  startupLogger.log(`NODE_ENV is set to ${cfg.nodeEnv}.`, 'Bootstrap');

  app.enableShutdownHooks();
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new RequestIdInterceptor());

  // Official NestJS CORS integration (delegates to @fastify/cors on FastifyAdapter)
  // Explicit origin allowlist only — never wildcard on authenticated APIs.
  app.enableCors({
    origin: cfg.corsOrigins.length > 0 ? cfg.corsOrigins : false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'x-darasa-context',
      'x-darasa-active-role',
      'x-request-id',
    ],
    credentials: false,
  });

  const fastify = app.getHttpAdapter().getInstance();

  // Official @fastify/helmet plugin (iframe-safe: frameguard disabled; CSP disabled for Swagger UI)
  await fastify.register(fastifyHelmet, {
    frameguard: false,
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });

  // Propagate native Fastify req.id as x-request-id + Permissions-Policy + deferred 501 routes
  fastify.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const authReq = req as AuthFastifyRequest;
    const requestId = typeof req.id === 'string' && req.id ? req.id : generateUuid();
    authReq.requestId = requestId;

    reply.raw.setHeader('x-request-id', requestId);
    reply.raw.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');

    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0] || '';
    if (pathname === '/api/finance' || pathname.startsWith('/api/finance/')) {
      reply
        .code(501)
        .send(
          formatErrorEnvelope(
            new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 5 per Darasa360° roadmap.'),
            requestId
          )
        );
      return;
    }
    if (pathname === '/api/attendance' || pathname.startsWith('/api/attendance/')) {
      reply
        .code(501)
        .send(
          formatErrorEnvelope(
            new ApiError(501, 'NOT_IMPLEMENTED', 'Deferred to Phase 6 per Darasa360° roadmap.'),
            requestId
          )
        );
      return;
    }
  });

  // Interactive Swagger UI documentation served via @nestjs/swagger + Fastify
  if (!isProd) {
    setupSwagger(app);
  }

  // Serve the built client whenever client/dist exists (single-port AI Studio & production).
  // Use an onRequest SPA fallback instead of setNotFoundHandler because NestJS registers
  // its own Fastify notFoundHandler during app.init().
  const distDir = path.resolve(clientDir, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (fs.existsSync(distDir) && fs.existsSync(indexHtmlPath)) {
    const distRootWithSep = distDir.endsWith(path.sep) ? distDir : `${distDir}${path.sep}`;
    await fastify.register(fastifyStatic, {
      root: distDir,
      wildcard: false,
      decorateReply: false,
    });

    fastify.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return;
      const rawUrl = req.url || '';
      const pathname = rawUrl.split('?')[0] || '/';
      if (pathname === '/api' || pathname.startsWith('/api/')) return;
      if (pathname === '/') return;

      let decodedPath = pathname;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        return;
      }
      const candidatePath = path.resolve(distDir, `.${decodedPath}`);
      if (
        candidatePath.startsWith(distRootWithSep) &&
        fs.existsSync(candidatePath) &&
        fs.statSync(candidatePath).isFile()
      ) {
        return;
      }

      if (path.extname(decodedPath)) {
        return;
      }

      reply.code(200).type('text/html; charset=utf-8').send(fs.readFileSync(indexHtmlPath, 'utf8'));
    });
  }

  await app.init();
  return app;
}

async function bootstrap() {
  const port = Number(process.env.PORT || 3000);
  const app = await createDarasaNestApp();
  await app.listen(port, '0.0.0.0');
  app.get(Logger).log(`Darasa360 NestJS + Fastify server listening on port ${port}.`, 'Bootstrap');
}

bootstrap().catch((err) => {
  console.error('Failed to start Darasa360° server:', err);
  process.exit(1);
});
