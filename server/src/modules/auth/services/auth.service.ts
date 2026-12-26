import type { OrganizationSchoolStructure, SafeUser } from '../../../../../shared/types.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import {
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateOpaqueToken,
  generateRecoveryCodes,
  hashOpaqueToken,
  hashRecoveryCode,
  signJwt,
  verifyJwt,
  verifyTotpCode,
} from '../../../core/crypto.ts';
import { ApiError } from '../../../core/errors.ts';
import type { DomainEventBus } from '../../../core/eventBus.ts';
import type { AuditService } from '../../audit/public.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import type { IdentityService } from '../../identity/public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import type { TenancyService } from '../../tenancy/public.ts';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: SafeUser;
}

export interface RegisterResult {
  user: SafeUser;
  verificationRequired: true;
  expiresInHours: number;
  emailDeliveryConfigured: boolean;
  /** Included only in non-production when no outbound email transport is configured. */
  previewVerificationToken?: string;
}

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

export class AuthService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly config: ConfigService,
    private readonly identity: IdentityService,
    private readonly tenancy: TenancyService,
    private readonly memberships: MembershipService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public register(input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSchoolStructure?: OrganizationSchoolStructure;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RegisterResult {
    const cfg = this.config.get();
    return this.db.transaction(() => {
      const verificationToken = generateOpaqueToken(32);
      const verificationTokenHash = hashOpaqueToken(verificationToken, cfg.refreshTokenPepper);
      const verificationExpiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS).toISOString();

      const user = this.identity.createUser({
        email: input.email,
        password: input.password,
        fullName: input.fullName,
        emailVerificationTokenHash: verificationTokenHash,
        emailVerificationExpiresAt: verificationExpiresAt,
      });

      let createdTenantId: string | null = null;
      if (input.organizationName && input.organizationName.trim().length >= 2) {
        const tenant = this.tenancy.createTenant({
          name: input.organizationName.trim(),
          schoolStructure: input.organizationSchoolStructure ?? 'MULTIPLE',
          actorUserId: user.id,
          correlationId: input.correlationId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        createdTenantId = tenant.id;
        this.memberships.addTenantMembership({
          tenantId: tenant.id,
          userId: user.id,
          actorUserId: user.id,
          correlationId: input.correlationId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      this.audit.record({
        tenantId: createdTenantId,
        schoolId: null,
        campusId: null,
        actorUserId: user.id,
        action: 'auth.register',
        entityType: 'user',
        entityId: user.id,
        metadata: {
          email: user.email,
          organizationCreated: Boolean(createdTenantId),
          verificationRequired: true,
        },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'UserRegistered',
        occurredAt: new Date().toISOString(),
        correlationId: input.correlationId,
        actorUserId: user.id,
        tenantId: createdTenantId,
        schoolId: null,
        campusId: null,
        payload: { email: user.email },
      });

      return {
        user,
        verificationRequired: true,
        expiresInHours: 24,
        emailDeliveryConfigured: false,
        ...(cfg.nodeEnv !== 'production' ? { previewVerificationToken: verificationToken } : {}),
      };
    });
  }

  public verifyEmail(input: {
    token: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { verified: true; email: string; user: SafeUser } {
    const cfg = this.config.get();
    const tokenHash = hashOpaqueToken(input.token.trim(), cfg.refreshTokenPepper);
    const rawUser = this.identity.findRawByEmailVerificationHash(tokenHash);
    if (!rawUser) {
      throw new ApiError(
        400,
        'INVALID_VERIFICATION_TOKEN',
        'This confirmation code is invalid or has already been used.'
      );
    }

    if (
      !rawUser.emailVerificationExpiresAt ||
      new Date(rawUser.emailVerificationExpiresAt).getTime() <= Date.now()
    ) {
      throw new ApiError(
        400,
        'VERIFICATION_TOKEN_EXPIRED',
        'This confirmation code has expired. Request a new one to continue.'
      );
    }

    return this.db.transaction(() => {
      const updated = this.identity.markEmailVerified(rawUser.id);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(rawUser.id)[0] ?? null;

      this.audit.record({
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: rawUser.id,
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { email: rawUser.email },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { verified: true, email: updated.email, user: updated };
    });
  }

  public resendVerification(input: {
    email: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { sent: true; emailDeliveryConfigured: boolean } {
    const cfg = this.config.get();
    const rawUser = this.identity.findRawByEmail(input.email);

    // Return identical response regardless of account existence to prevent enumeration.
    if (!rawUser || rawUser.emailVerified || rawUser.status !== 'ACTIVE') {
      return { sent: true, emailDeliveryConfigured: false };
    }

    return this.db.transaction(() => {
      const verificationToken = generateOpaqueToken(32);
      const verificationTokenHash = hashOpaqueToken(verificationToken, cfg.refreshTokenPepper);
      const verificationExpiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS).toISOString();

      this.identity.setEmailVerificationToken(
        rawUser.id,
        verificationTokenHash,
        verificationExpiresAt
      );

      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: rawUser.id,
        action: 'auth.verification_resent',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { email: rawUser.email },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { sent: true, emailDeliveryConfigured: false };
    });
  }

  public login(input: {
    email: string;
    password: string;
    twoFactorCode?: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TokenPair {
    const cfg = this.config.get();
    const user = this.identity.verifyCredentials(input.email, input.password);
    if (!user) {
      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: null,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: null,
        metadata: { email: input.email.toLowerCase() },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!user.emailVerified) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Please confirm your email address before signing in.'
      );
    }

    // Optional user-controlled 2FA challenge when enabled on the account
    if (user.twoFactorEnabled) {
      const code = input.twoFactorCode?.trim();
      if (!code) {
        throw new ApiError(
          401,
          'TWO_FACTOR_REQUIRED',
          'Enter the 6-digit 2FA code from your authenticator app or a recovery code.'
        );
      }

      const rawUser = this.identity.findRawById(user.id);
      let verified = false;
      let usedRecoveryCode = false;

      if (rawUser?.twoFactorSecretEncrypted && /^\d{6}$/.test(code)) {
        try {
          const secret = decryptSecret(rawUser.twoFactorSecretEncrypted, cfg.twoFactorEncryptionKey);
          verified = verifyTotpCode(secret, code);
        } catch {
          verified = false;
        }
      }

      if (!verified) {
        const recoveryHash = hashRecoveryCode(code, cfg.refreshTokenPepper);
        if (this.identity.consumeTwoFactorRecoveryCode(user.id, recoveryHash)) {
          verified = true;
          usedRecoveryCode = true;
        }
      }

      if (!verified) {
        this.audit.record({
          tenantId: null,
          schoolId: null,
          campusId: null,
          actorUserId: user.id,
          action: 'auth.two_factor_failed',
          entityType: 'user',
          entityId: user.id,
          metadata: {},
          correlationId: input.correlationId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        throw new ApiError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid 2FA verification or recovery code.');
      }

      if (usedRecoveryCode) {
        this.audit.record({
          tenantId: null,
          schoolId: null,
          campusId: null,
          actorUserId: user.id,
          action: 'auth.two_factor_recovery_used',
          entityType: 'user',
          entityId: user.id,
          metadata: {},
          correlationId: input.correlationId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }
    }

    return this.db.transaction(() => {
      const tokens = this.issueSessionTokens({
        user,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.login',
        entityType: 'session',
        entityId: tokens.sessionId,
        metadata: { email: user.email, twoFactorVerified: user.twoFactorEnabled },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'UserLoggedIn',
        occurredAt: new Date().toISOString(),
        correlationId: input.correlationId,
        actorUserId: user.id,
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        payload: { sessionId: tokens.sessionId },
      });

      return {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: cfg.jwtAccessTtl,
        user,
      };
    });
  }

  public beginTwoFactorEnroll(userId: string): {
    secret: string;
    otpauthUri: string;
    issuer: string;
  } {
    const cfg = this.config.get();
    const user = this.identity.getSafeUser(userId);
    const secret = generateBase32Secret(20);
    const encrypted = encryptSecret(secret, cfg.twoFactorEncryptionKey);
    this.identity.setPendingTwoFactorSecret(user.id, encrypted);
    const otpauthUri = buildOtpAuthUri('Darasa360', user.email, secret);
    return { secret, otpauthUri, issuer: 'Darasa360' };
  }

  public confirmTwoFactorEnroll(input: {
    userId: string;
    code: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { user: SafeUser; recoveryCodes: string[] } {
    const cfg = this.config.get();
    const rawUser = this.identity.findRawById(input.userId);
    if (!rawUser || !rawUser.twoFactorSecretEncrypted) {
      throw new ApiError(400, 'TWO_FACTOR_NOT_STARTED', 'Start 2FA setup before verifying a code.');
    }

    let secret: string;
    try {
      secret = decryptSecret(rawUser.twoFactorSecretEncrypted, cfg.twoFactorEncryptionKey);
    } catch {
      throw new ApiError(400, 'TWO_FACTOR_RESET_REQUIRED', 'Please restart 2FA setup to generate a new key.');
    }

    if (!verifyTotpCode(secret, input.code)) {
      throw new ApiError(400, 'INVALID_TWO_FACTOR_CODE', 'Verification code did not match. Check your authenticator app clock and try again.');
    }

    return this.db.transaction(() => {
      const recoveryCodes = generateRecoveryCodes(8);
      const hashes = recoveryCodes.map((c) => hashRecoveryCode(c, cfg.refreshTokenPepper));
      const updated = this.identity.enableTwoFactor(rawUser.id, hashes);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(rawUser.id)[0] ?? null;

      this.audit.record({
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: rawUser.id,
        action: 'auth.two_factor_enabled',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { recoveryCodesIssued: recoveryCodes.length },
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'TwoFactorEnabled',
        occurredAt: new Date().toISOString(),
        correlationId: input.correlationId,
        actorUserId: rawUser.id,
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        payload: {},
      });

      return { user: updated, recoveryCodes };
    });
  }

  public disableTwoFactor(input: {
    userId: string;
    password: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): SafeUser {
    const user = this.identity.getSafeUser(input.userId);
    const verified = this.identity.verifyCredentials(user.email, input.password);
    if (!verified) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }

    return this.db.transaction(() => {
      const updated = this.identity.disableTwoFactor(user.id);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.two_factor_disabled',
        entityType: 'user',
        entityId: user.id,
        metadata: {},
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'TwoFactorDisabled',
        occurredAt: new Date().toISOString(),
        correlationId: input.correlationId,
        actorUserId: user.id,
        tenantId: primaryCtx?.tenantId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        payload: {},
      });

      return updated;
    });
  }

  /**
   * Validates refresh token, rotates it atomically, and detects reuse.
   * Reusing an already-rotated token immediately revokes the entire session (ADR-008).
   */
  public refresh(input: {
    refreshToken: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TokenPair {
    const cfg = this.config.get();
    const tokenHash = hashOpaqueToken(input.refreshToken, cfg.refreshTokenPepper);
    const stored = this.identity.findRefreshTokenByHash(tokenHash);
    if (!stored) {
      throw new ApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or unrecognized.');
    }

    const session = this.identity.getSessionById(stored.sessionId);
    if (!session || session.revokedAt !== null) {
      throw new ApiError(401, 'SESSION_REVOKED', 'Session has been revoked. Please sign in again.');
    }

    // Reuse detection: token was already rotated/used!
    if (stored.usedAt !== null) {
      this.db.transaction(() => {
        this.identity.revokeSession(session.id);
        this.audit.record({
          tenantId: null,
          schoolId: null,
          campusId: null,
          actorUserId: session.userId,
          action: 'auth.refresh_token_reused',
          entityType: 'session',
          entityId: session.id,
          metadata: { reusedTokenId: stored.id, actionTaken: 'session_revoked' },
          correlationId: input.correlationId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      });

      this.events.emit({
        name: 'RefreshTokenReused',
        occurredAt: new Date().toISOString(),
        correlationId: input.correlationId,
        actorUserId: session.userId,
        tenantId: null,
        schoolId: null,
        campusId: null,
        payload: { sessionId: session.id },
      });

      throw new ApiError(
        401,
        'REFRESH_TOKEN_REUSED',
        'Refresh token reuse detected. Session has been revoked for security.'
      );
    }

    if (new Date(stored.expiresAt).getTime() <= Date.now()) {
      this.identity.revokeSession(session.id);
      throw new ApiError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired. Please sign in again.');
    }

    return this.db.transaction(() => {
      const user = this.identity.getSafeUser(session.userId);
      const newRefreshToken = generateOpaqueToken(32);
      const newHash = hashOpaqueToken(newRefreshToken, cfg.refreshTokenPepper);
      const expiresAt = new Date(Date.now() + cfg.refreshTokenTtl * 1000).toISOString();

      this.identity.rotateRefreshToken({
        oldTokenId: stored.id,
        sessionId: session.id,
        newTokenHash: newHash,
        expiresAt,
      });

      const accessToken = signJwt(
        { sub: user.id, sid: session.id, email: user.email },
        cfg.jwtAccessSecret,
        cfg.jwtAccessTtl
      );

      return {
        accessToken,
        refreshToken: newRefreshToken,
        expiresIn: cfg.jwtAccessTtl,
        user,
      };
    });
  }

  public logout(input: {
    sessionId: string;
    userId: string;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): void {
    this.db.transaction(() => {
      this.identity.revokeSession(input.sessionId);
      this.audit.record({
        tenantId: null,
        schoolId: null,
        campusId: null,
        actorUserId: input.userId,
        action: 'auth.logout',
        entityType: 'session',
        entityId: input.sessionId,
        metadata: {},
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public verifyAccessToken(token: string): { userId: string; sessionId: string; email: string } {
    const cfg = this.config.get();
    const payload = verifyJwt(token, cfg.jwtAccessSecret);
    if (!payload) {
      throw new ApiError(401, 'INVALID_ACCESS_TOKEN', 'Access token is invalid or expired.');
    }
    const session = this.identity.getSessionById(payload.sid);
    if (!session || session.revokedAt !== null) {
      throw new ApiError(401, 'SESSION_REVOKED', 'Session is no longer active.');
    }
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      throw new ApiError(401, 'SESSION_EXPIRED', 'Session has expired.');
    }
    return { userId: payload.sub, sessionId: payload.sid, email: payload.email };
  }

  private issueSessionTokens(input: {
    user: SafeUser;
    ip?: string | null;
    userAgent?: string | null;
  }): { accessToken: string; refreshToken: string; sessionId: string } {
    const cfg = this.config.get();
    const refreshToken = generateOpaqueToken(32);
    const refreshTokenHash = hashOpaqueToken(refreshToken, cfg.refreshTokenPepper);
    const expiresAt = new Date(Date.now() + cfg.refreshTokenTtl * 1000).toISOString();

    const { session } = this.identity.createSession({
      userId: input.user.id,
      refreshTokenHash,
      expiresAt,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    const accessToken = signJwt(
      { sub: input.user.id, sid: session.id, email: input.user.email },
      cfg.jwtAccessSecret,
      cfg.jwtAccessTtl
    );

    return { accessToken, refreshToken, sessionId: session.id };
  }
}
