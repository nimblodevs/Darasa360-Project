import { ApiError } from './app-error.ts';

export class ConflictError extends ApiError {
  constructor(code = 'CONFLICT', message = 'Resource conflict.') {
    super(409, code, message);
    this.name = 'ConflictError';
  }
}
