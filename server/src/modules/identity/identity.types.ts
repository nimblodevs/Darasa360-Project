import type { RecordStatus } from '../../common/types/domain.ts';

export type TwoFactorMethod = 'TOTP' | 'EMAIL_OTP';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  status: RecordStatus;
  roleKey?: string | null;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  twoFactorMethod?: TwoFactorMethod | null;
  isPlatformAdmin?: boolean;
  isPlatformAdminAccount?: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserSessionInfo {
  id: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  isCurrent: boolean;
}
