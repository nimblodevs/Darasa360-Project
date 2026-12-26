import { ApiError } from './app-error.ts';

export class NotImplementedError extends ApiError {
  constructor(message = 'Not implemented.') {
    super(501, 'NOT_IMPLEMENTED', message);
    this.name = 'NotImplementedError';
  }
}
