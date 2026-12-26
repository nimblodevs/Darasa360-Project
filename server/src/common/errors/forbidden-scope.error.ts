import { ApiError } from './app-error.ts';

export class ForbiddenScopeError extends ApiError {
  constructor(message = 'Access denied for this scope.') {
    super(403, 'FORBIDDEN_SCOPE', message);
    this.name = 'ForbiddenScopeError';
  }
}
