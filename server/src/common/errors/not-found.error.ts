import { ApiError } from './app-error.ts';

export class NotFoundError extends ApiError {
  constructor(code = 'NOT_FOUND', message = 'Resource not found.') {
    super(404, code, message);
    this.name = 'NotFoundError';
  }
}
