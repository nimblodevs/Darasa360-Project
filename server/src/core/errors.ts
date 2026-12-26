import type { ErrorEnvelope } from '../../../shared/types.ts';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function formatErrorEnvelope(
  err: ApiError,
  correlationId: string
): ErrorEnvelope {
  return {
    error: {
      code: err.code,
      message: err.message,
      correlationId,
      ...(err.details !== undefined ? { details: err.details } : {}),
    },
  };
}
