import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Options as PinoHttpOptions } from 'pino-http';
import type { AppConfig } from '../../config/config.service.ts';
import { generateUuid } from '../../core/crypto.ts';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'password',
  'accessToken',
  'refreshToken',
  'token',
  'twoFactorSecret',
  'secret',
  'apiKey',
  '*.password',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.twoFactorSecret',
  '*.secret',
  '*.apiKey',
];

export function resolveCorrelationId(req: IncomingMessage): string {
  const raw = req.headers['x-correlation-id'];
  const incoming = Array.isArray(raw) ? raw[0] : raw;
  return typeof incoming === 'string' && incoming.length > 0 && incoming.length <= 64
    ? incoming
    : generateUuid();
}

export function buildPinoHttpOptions(cfg: Readonly<AppConfig>): PinoHttpOptions {
  const isProd = cfg.nodeEnv === 'production';

  return {
    level: cfg.logLevel,
    genReqId: resolveCorrelationId,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    autoLogging: {
      ignore: (req: IncomingMessage) => {
        const url = req.url || '';
        return !(url === '/api' || url.startsWith('/api/') || url.startsWith('/api?'));
      },
    },
    customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    customSuccessMessage: (req: IncomingMessage, res: ServerResponse) =>
      `${req.method} ${req.url} -> ${res.statusCode}`,
    customErrorMessage: (req: IncomingMessage, res: ServerResponse, err: Error) =>
      `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`,
    serializers: {
      req: (req) => ({
        id: req.id,
        method: req.method,
        url: req.url,
        remoteAddress: req.remoteAddress,
        userAgent: req.headers?.['user-agent'],
      }),
      res: (res) => ({
        statusCode: res.statusCode,
      }),
    },
    transport: isProd
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            colorize: true,
            singleLine: true,
            translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l',
            ignore: 'pid,hostname',
          },
        },
  };
}
