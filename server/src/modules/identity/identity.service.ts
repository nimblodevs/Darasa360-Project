import type { SafeUser, TwoFactorMethod, UserSessionInfo } from './identity.types.ts';
import type { DarasaDatabase, DbRefreshTokenRow, DbSessionRow, DbUserRow } from '../../core/db.ts';
import { generateUuid, hashPassword, verifyPassword } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';

function toSafeUser(row: DbUserRow): SafeUser {
  const twoFactorEnabled = Boolean(row.twoFactorEnabled);
  const effectiveRoleKey = row.isPlatformAdmin ? 'platform_admin' : (row.roleKey ?? 'user');
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl ?? null,
    status: row.status,
    roleKey: effectiveRoleKey,
    isPlatformAdmin: Boolean(row.isPlatformAdmin),
    mustChangePassword: Boolean(row.mustChangePassword),
    emailVerified: Boolean(row.emailVerified),
    emailVerifiedAt: row.emailVerifiedAt ?? null,
    twoFactorEnabled,
    twoFactorMethod: twoFactorEnabled ? (row.twoFactorMethod ?? 'TOTP') : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class IdentityService {
  constructor(private readonly db: DarasaDatabase) {}

  public findRawByEmail(email: string): DbUserRow | null {
    const normalized = email.trim().toLowerCase();
    return (
      this.db.tables.users.find(
        (u) => u.email.toLowerCase() === normalized && u.deletedAt === null
      ) ?? null
    );
  }

  public findRawById(userId: string): DbUserRow | null {
    return (
      this.db.tables.users.find((u) => u.id === userId && u.deletedAt === null) ?? null
    );
  }

  public getSafeUser(userId: string): SafeUser {
    const user = this.findRawById(userId);
    if (!user) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(user);
  }

  public createUser(input: {
    email: string;
    password: string;
    fullName: string;
    roleKey?: string;
    emailVerificationTokenHash?: string | null;
    emailVerificationExpiresAt?: string | null;
  }): SafeUser {
    const now = new Date().toISOString();
    const existing = this.findRawByEmail(input.email);
    if (existing) {
      throw new ApiError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    const row = this.db.insertUser({
      id: generateUuid(),
      email: input.email.trim().toLowerCase(),
      passwordHash: hashPassword(input.password),
      fullName: input.fullName.trim(),
      status: 'ACTIVE',
      roleKey: input.roleKey ?? 'user',
      emailVerified: false,
      emailVerifiedAt: null,
      emailVerificationTokenHash: input.emailVerificationTokenHash ?? null,
      emailVerificationExpiresAt: input.emailVerificationExpiresAt ?? null,
      twoFactorEnabled: false,
      twoFactorMethod: null,
      twoFactorSecretEncrypted: null,
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    return toSafeUser(row);
  }

  public findRawByEmailVerificationHash(tokenHash: string): DbUserRow | null {
    return (
      this.db.tables.users.find(
        (u) => u.deletedAt === null && u.emailVerificationTokenHash === tokenHash
      ) ?? null
    );
  }

  public setEmailVerificationToken(
    userId: string,
    tokenHash: string,
    expiresAt: string
  ): void {
    const updated = this.db.updateUser(userId, {
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: expiresAt,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
  }

  public markEmailVerified(userId: string): SafeUser {
    const now = new Date().toISOString();
    const updated = this.db.updateUser(userId, {
      emailVerified: true,
      emailVerifiedAt: now,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(updated);
  }

  public verifyCredentials(email: string, password: string): SafeUser | null {
    const user = this.findRawByEmail(email);
    if (!user || user.status !== 'ACTIVE') return null;
    if (!verifyPassword(password, user.passwordHash)) return null;
    return toSafeUser(user);
  }

  public updateProfile(
    userId: string,
    patch: { fullName?: string; avatarUrl?: string | null }
  ): SafeUser {
    const dbPatch: Partial<DbUserRow> = {};
    if (patch.fullName !== undefined) {
      dbPatch.fullName = patch.fullName.trim();
    }
    if (patch.avatarUrl !== undefined) {
      dbPatch.avatarUrl = patch.avatarUrl?.trim() || null;
    }
    const updated = this.db.updateUser(userId, dbPatch);
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(updated);
  }

  public updatePassword(
    userId: string,
    newPassword: string,
    options?: { clearMustChangePassword?: boolean }
  ): SafeUser {
    const dbPatch: Partial<DbUserRow> = {
      passwordHash: hashPassword(newPassword),
    };
    if (options?.clearMustChangePassword) {
      dbPatch.mustChangePassword = false;
    }
    const updated = this.db.updateUser(userId, dbPatch);
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(updated);
  }

  public createSession(input: {
    userId: string;
    refreshTokenHash: string;
    expiresAt: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { session: DbSessionRow; refreshTokenRow: DbRefreshTokenRow } {
    const now = new Date().toISOString();
    const session = this.db.insertSession({
      id: generateUuid(),
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      userAgent: input.userAgent ?? null,
      ip: input.ip ?? null,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: now,
    });
    const refreshTokenRow = this.db.insertRefreshToken({
      id: generateUuid(),
      sessionId: session.id,
      tokenHash: input.refreshTokenHash,
      rotatedFrom: null,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: now,
    });
    return { session, refreshTokenRow };
  }

  public getSessionById(sessionId: string): DbSessionRow | null {
    return this.db.tables.sessions.find((s) => s.id === sessionId) ?? null;
  }

  public findRefreshTokenByHash(tokenHash: string): DbRefreshTokenRow | null {
    return this.db.tables.refreshTokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }

  public rotateRefreshToken(input: {
    oldTokenId: string;
    sessionId: string;
    newTokenHash: string;
    expiresAt: string;
  }): DbRefreshTokenRow {
    const now = new Date().toISOString();
    this.db.updateRefreshToken(input.oldTokenId, { usedAt: now });
    this.db.updateSession(input.sessionId, {
      refreshTokenHash: input.newTokenHash,
      expiresAt: input.expiresAt,
    });
    return this.db.insertRefreshToken({
      id: generateUuid(),
      sessionId: input.sessionId,
      tokenHash: input.newTokenHash,
      rotatedFrom: input.oldTokenId,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: now,
    });
  }

  public revokeSession(sessionId: string): DbSessionRow | null {
    return this.db.updateSession(sessionId, { revokedAt: new Date().toISOString() });
  }

  public listSessionsForUser(userId: string, currentSessionId: string): UserSessionInfo[] {
    return this.db.tables.sessions
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 25)
      .map((s) => ({
        id: s.id,
        userAgent: s.userAgent,
        ip: s.ip,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
        createdAt: s.createdAt,
        isCurrent: s.id === currentSessionId,
      }));
  }

  public setPendingTwoFactorSecret(userId: string, secretEncrypted: string): void {
    const updated = this.db.updateUser(userId, {
      twoFactorSecretEncrypted: secretEncrypted,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
  }

  public setPendingTwoFactorEmailOtp(
    userId: string,
    otpHash: string,
    expiresAt: string
  ): void {
    const updated = this.db.updateUser(userId, {
      twoFactorEmailOtpHash: otpHash,
      twoFactorEmailOtpExpiresAt: expiresAt,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
  }

  public clearTwoFactorEmailOtp(userId: string): void {
    const updated = this.db.updateUser(userId, {
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
  }

  public enableTwoFactor(
    userId: string,
    recoveryCodesHash: string[],
    method: TwoFactorMethod = 'TOTP'
  ): SafeUser {
    const updated = this.db.updateUser(userId, {
      twoFactorEnabled: true,
      twoFactorMethod: method,
      ...(method === 'EMAIL_OTP' ? { twoFactorSecretEncrypted: null } : {}),
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: recoveryCodesHash,
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(updated);
  }

  public disableTwoFactor(userId: string): SafeUser {
    const updated = this.db.updateUser(userId, {
      twoFactorEnabled: false,
      twoFactorMethod: null,
      twoFactorSecretEncrypted: null,
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: [],
    });
    if (!updated) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    return toSafeUser(updated);
  }

  public consumeTwoFactorRecoveryCode(userId: string, codeHash: string): boolean {
    const user = this.findRawById(userId);
    if (!user || !user.twoFactorRecoveryCodesHash.length) return false;
    const idx = user.twoFactorRecoveryCodesHash.indexOf(codeHash);
    if (idx === -1) return false;
    const remaining = user.twoFactorRecoveryCodesHash.slice();
    remaining.splice(idx, 1);
    this.db.updateUser(userId, { twoFactorRecoveryCodesHash: remaining });
    return true;
  }
}
