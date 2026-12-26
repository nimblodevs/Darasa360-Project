export {
  AuthService,
  type RegisterResult,
  type TokenPair,
  type TwoFactorChallengeResult,
} from './services/auth.service.ts';

export const AUTH_CONTRACT = Symbol('AUTH_CONTRACT');
