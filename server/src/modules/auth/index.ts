export {
  AuthService,
  type RegisterResult,
  type TokenPair,
  type TwoFactorChallengeResult,
} from './auth.service.ts';

export const AUTH_CONTRACT = Symbol('AUTH_CONTRACT');
