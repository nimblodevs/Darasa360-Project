import type {
  SafeUser,
  TwoFactorMethod,
} from '../identity/index.ts';
import type { OrganizationSchoolStructure } from '../organizations/index.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import {
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateBase32Secret,
  generateNumericOtp,
  generateOpaqueToken,
  generateRecoveryCodes,
  hashEmailOtp,
  hashOpaqueToken,
  hashRecoveryCode,
  signJwt,
  signTwoFactorChallengeToken,
  timingSafeHexEqual,
  verifyJwt,
  verifyTotpCode,
  verifyTwoFactorChallengeToken,
} from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { IdentityService } from '../identity/index.ts';
import type { MailService } from '../mail/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: SafeUser;
}

export interface RegisterResult {
  user: SafeUser;
  verificationRequired: true;
  expiresInMinutes: number;
  emailDeliveryConfigured: boolean;
  /** Included only in non-production when no outbound email transport is configured. */
  previewVerificationToken?: string;
}

export interface TwoFactorChallengeResult {
  twoFactorRequired: true;
  method: TwoFactorMethod;
  challengeToken: string;
  expiresInSeconds: number;
  email: string;
  emailDeliveryConfigured?: boolean;
  /** Included only in non-production when no outbound email transport is configured. */
  previewOtp?: string;
}

const EMAIL_OTP_TTL_MINUTES = 10;
const EMAIL_OTP_TTL_MS = EMAIL_OTP_TTL_MINUTES * 60 * 1000;
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 300;

export class AuthService {
  private readonly emailOtpFailures = new Map<string, number>();
  private readonly twoFactorEmailOtpFailures = new Map<string, number>();

  constructor(
    private readonly db: DarasaDatabase,
    private readonly config: ConfigService,
    private readonly identity: IdentityService,
    private readonly organizations: OrganizationsService,
    private readonly memberships: MembershipService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly mail?: MailService
  ) {}

  public register(input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSchoolStructure?: OrganizationSchoolStructure;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): RegisterResult {
    const cfg = this.config.get();
    const emailDeliveryConfigured = Boolean(this.mail?.isConfigured());
    let emittedToken = '';
    const result = this.db.transaction(() => {
      const verificationOtp = generateNumericOtp(6);
      const verificationTokenHash = hashEmailOtp(
        input.email,
        verificationOtp,
        cfg.refreshTokenPepper
      );
      const verificationExpiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString();

      const user = this.identity.createUser({
        email: input.email,
        password: input.password,
        fullName: input.fullName,
        emailVerificationTokenHash: verificationTokenHash,
        emailVerificationExpiresAt: verificationExpiresAt,
      });

      let createdOrganizationId: string | null = null;
      if (input.organizationName && input.organizationName.trim().length >= 2) {
        const organization = this.organizations.createOrganization({
          name: input.organizationName.trim(),
          schoolStructure: input.organizationSchoolStructure ?? 'MULTIPLE',
          actorUserId: user.id,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        createdOrganizationId = organization.id;
        this.memberships.addOrganizationMembership({
          organizationId: organization.id,
          userId: user.id,
          actorUserId: user.id,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      this.audit.record({
        organizationId: createdOrganizationId,
        schoolId: null,
        campusId: null,
        actorUserId: user.id,
        action: 'auth.register',
        entityType: 'user',
        entityId: user.id,
        metadata: {
          email: user.email,
          roleKey: user.roleKey ?? 'user',
          organizationCreated: Boolean(createdOrganizationId),
          verificationRequired: true,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'UserRegistered',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: user.id,
        organizationId: createdOrganizationId,
        schoolId: null,
        campusId: null,
        payload: { email: user.email },
      });

      emittedToken = verificationOtp;
      this.emailOtpFailures.delete(user.id);

      return {
        user,
        verificationRequired: true as const,
        expiresInMinutes: EMAIL_OTP_TTL_MINUTES,
        emailDeliveryConfigured,
        ...(cfg.nodeEnv !== 'production' && !emailDeliveryConfigured
          ? { previewVerificationToken: verificationOtp }
          : {}),
      };
    });

    if (this.mail?.isConfigured() && emittedToken) {
      void this.mail.sendVerificationEmail({
        to: result.user.email,
        fullName: result.user.fullName,
        otp: emittedToken,
        expiresInMinutes: result.expiresInMinutes,
        baseUrl: input.baseUrl,
      });
    }

    return result;
  }

  public verifyEmail(input: {
    email: string;
    token: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): { verified: true; email: string; user: SafeUser } {
    const cfg = this.config.get();
    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedOtp = input.token.trim();

    if (!/^\d{6}$/.test(normalizedOtp)) {
      throw new ApiError(
        400,
        'INVALID_VERIFICATION_TOKEN',
        'Enter the 6-digit verification code sent to your email.'
      );
    }

    const rawUser = this.identity.findRawByEmail(normalizedEmail);
    if (!rawUser || rawUser.emailVerified || !rawUser.emailVerificationTokenHash) {
      throw new ApiError(
        400,
        'INVALID_VERIFICATION_TOKEN',
        'This verification code is invalid or has already been used.'
      );
    }

    if (
      !rawUser.emailVerificationExpiresAt ||
      new Date(rawUser.emailVerificationExpiresAt).getTime() <= Date.now()
    ) {
      this.emailOtpFailures.delete(rawUser.id);
      throw new ApiError(
        400,
        'VERIFICATION_TOKEN_EXPIRED',
        'This verification code has expired. Request a new code to continue.'
      );
    }

    const expectedHash = hashEmailOtp(rawUser.email, normalizedOtp, cfg.refreshTokenPepper);
    if (!timingSafeHexEqual(rawUser.emailVerificationTokenHash, expectedHash)) {
      const nextFailures = (this.emailOtpFailures.get(rawUser.id) ?? 0) + 1;
      if (nextFailures >= EMAIL_OTP_MAX_ATTEMPTS) {
        this.emailOtpFailures.delete(rawUser.id);
        this.identity.setEmailVerificationToken(rawUser.id, '', new Date(0).toISOString());
        this.audit.record({
          organizationId: null,
          schoolId: null,
          campusId: null,
          actorUserId: rawUser.id,
          action: 'auth.email_otp_locked',
          entityType: 'user',
          entityId: rawUser.id,
          metadata: { email: rawUser.email, attempts: nextFailures },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        throw new ApiError(
          429,
          'VERIFICATION_ATTEMPTS_EXCEEDED',
          'Too many incorrect codes. Request a new verification code to continue.'
        );
      }
      this.emailOtpFailures.set(rawUser.id, nextFailures);
      const remaining = EMAIL_OTP_MAX_ATTEMPTS - nextFailures;
      throw new ApiError(
        400,
        'INVALID_VERIFICATION_TOKEN',
        `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
      );
    }

    this.emailOtpFailures.delete(rawUser.id);

    const result = this.db.transaction(() => {
      const updated = this.identity.markEmailVerified(rawUser.id);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(rawUser.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: rawUser.id,
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { email: rawUser.email, method: 'otp' },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { verified: true as const, email: updated.email, user: updated };
    });

    if (this.mail?.isConfigured()) {
      void this.mail.sendWelcomeEmail({
        to: result.user.email,
        fullName: result.user.fullName,
        baseUrl: input.baseUrl,
      });
    }

    return result;
  }

  public resendVerification(input: {
    email: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): { sent: true; emailDeliveryConfigured: boolean; expiresInMinutes: number } {
    const cfg = this.config.get();
    const emailDeliveryConfigured = Boolean(this.mail?.isConfigured());
    const rawUser = this.identity.findRawByEmail(input.email);

    // Return identical response regardless of account existence to prevent enumeration.
    if (!rawUser || rawUser.emailVerified || rawUser.status !== 'ACTIVE') {
      return { sent: true, emailDeliveryConfigured, expiresInMinutes: EMAIL_OTP_TTL_MINUTES };
    }

    let emittedOtp = '';
    const result = this.db.transaction(() => {
      const verificationOtp = generateNumericOtp(6);
      const verificationTokenHash = hashEmailOtp(
        rawUser.email,
        verificationOtp,
        cfg.refreshTokenPepper
      );
      const verificationExpiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString();

      this.identity.setEmailVerificationToken(
        rawUser.id,
        verificationTokenHash,
        verificationExpiresAt
      );
      this.emailOtpFailures.delete(rawUser.id);

      this.audit.record({
        organizationId: null,
        schoolId: null,
        campusId: null,
        actorUserId: rawUser.id,
        action: 'auth.verification_resent',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { email: rawUser.email, method: 'otp' },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      emittedOtp = verificationOtp;
      return {
        sent: true as const,
        emailDeliveryConfigured,
        expiresInMinutes: EMAIL_OTP_TTL_MINUTES,
      };
    });

    if (this.mail?.isConfigured() && emittedOtp) {
      void this.mail.sendVerificationEmail({
        to: rawUser.email,
        fullName: rawUser.fullName,
        otp: emittedOtp,
        expiresInMinutes: EMAIL_OTP_TTL_MINUTES,
        isResend: true,
        baseUrl: input.baseUrl,
      });
    }

    return result;
  }

  public login(input: {
    email: string;
    password: string;
    twoFactorCode?: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): TokenPair {
    const cfg = this.config.get();
    const user = this.identity.verifyCredentials(input.email, input.password);
    if (!user) {
      this.audit.record({
        organizationId: null,
        schoolId: null,
        campusId: null,
        actorUserId: null,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: null,
        metadata: { email: input.email.toLowerCase() },
        requestId: input.requestId,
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

      if (rawUser?.twoFactorMethod === 'EMAIL_OTP' && /^\d{6}$/.test(code)) {
        verified = this.verifyTwoFactorEmailOtpCode(rawUser, code);
      }

      if (!verified && rawUser?.twoFactorSecretEncrypted && /^\d{6}$/.test(code)) {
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
          organizationId: null,
          schoolId: null,
          campusId: null,
          actorUserId: user.id,
          action: 'auth.two_factor_failed',
          entityType: 'user',
          entityId: user.id,
          metadata: {},
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
        throw new ApiError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid 2FA verification or recovery code.');
      }

      if (usedRecoveryCode) {
        this.audit.record({
          organizationId: null,
          schoolId: null,
          campusId: null,
          actorUserId: user.id,
          action: 'auth.two_factor_recovery_used',
          entityType: 'user',
          entityId: user.id,
          metadata: {},
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }
    }

    const result = this.db.transaction(() => {
      const tokens = this.issueSessionTokens({
        user,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.login',
        entityType: 'session',
        entityId: tokens.sessionId,
        metadata: { email: user.email, twoFactorVerified: user.twoFactorEnabled },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'UserLoggedIn',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: user.id,
        organizationId: primaryCtx?.organizationId ?? null,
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

    if (this.mail?.isConfigured()) {
      void this.mail.sendSignInAlertEmail({
        to: result.user.email,
        fullName: result.user.fullName,
        ip: input.ip,
        userAgent: input.userAgent,
        twoFactorVerified: result.user.twoFactorEnabled,
        baseUrl: input.baseUrl,
      });
    }

    return result;
  }

  public startTwoFactorChallenge(input: {
    email: string;
    password: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): TwoFactorChallengeResult {
    const cfg = this.config.get();
    const user = this.identity.verifyCredentials(input.email, input.password);
    if (!user) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }
    if (!user.emailVerified) {
      throw new ApiError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Please confirm your email address before signing in.'
      );
    }
    if (!user.twoFactorEnabled) {
      throw new ApiError(400, 'TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not enabled for this account.');
    }

    const rawUser = this.identity.findRawById(user.id);
    const method: TwoFactorMethod = rawUser?.twoFactorMethod ?? 'TOTP';

    const challengeToken = signTwoFactorChallengeToken(
      { userId: user.id, email: user.email },
      cfg.jwtAccessSecret,
      TWO_FACTOR_CHALLENGE_TTL_SECONDS
    );

    let otpDispatch:
      | { emailDeliveryConfigured: boolean; previewOtp?: string }
      | undefined;
    if (method === 'EMAIL_OTP') {
      const sent = this.issueTwoFactorEmailOtp(user.id, user.email, user.fullName, 'login');
      otpDispatch = {
        emailDeliveryConfigured: sent.emailDeliveryConfigured,
        ...(sent.previewOtp ? { previewOtp: sent.previewOtp } : {}),
      };
    }

    this.audit.record({
      organizationId: null,
      schoolId: null,
      campusId: null,
      actorUserId: user.id,
      action: 'auth.two_factor_challenge_issued',
      entityType: 'user',
      entityId: user.id,
      metadata: { email: user.email, method },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return {
      twoFactorRequired: true,
      method,
      challengeToken,
      expiresInSeconds: TWO_FACTOR_CHALLENGE_TTL_SECONDS,
      email: user.email,
      ...(otpDispatch ?? {}),
    };
  }

  public sendLoginTwoFactorEmailOtp(input: {
    challengeToken: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): {
    sent: true;
    email: string;
    expiresInMinutes: number;
    emailDeliveryConfigured: boolean;
    previewOtp?: string;
  } {
    const { userId } = this.verifyTwoFactorChallengeTokenOnly(input.challengeToken);
    const rawUser = this.identity.findRawById(userId);
    if (
      !rawUser ||
      rawUser.status !== 'ACTIVE' ||
      !rawUser.emailVerified ||
      !rawUser.twoFactorEnabled ||
      rawUser.twoFactorMethod !== 'EMAIL_OTP'
    ) {
      throw new ApiError(
        400,
        'TWO_FACTOR_EMAIL_OTP_UNAVAILABLE',
        'Email code verification is not enabled for this sign-in session.'
      );
    }

    const dispatched = this.issueTwoFactorEmailOtp(
      rawUser.id,
      rawUser.email,
      rawUser.fullName,
      'login'
    );

    this.audit.record({
      organizationId: null,
      schoolId: null,
      campusId: null,
      actorUserId: rawUser.id,
      action: 'auth.two_factor_email_otp_sent',
      entityType: 'user',
      entityId: rawUser.id,
      metadata: { email: rawUser.email, purpose: 'login' },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return dispatched;
  }

  public verifyTwoFactorChallengeTokenOnly(challengeToken: string): { userId: string; email: string } {
    const cfg = this.config.get();
    const payload = verifyTwoFactorChallengeToken(challengeToken, cfg.jwtAccessSecret);
    if (!payload) {
      throw new ApiError(
        401,
        'INVALID_TWO_FACTOR_CHALLENGE',
        'Your verification session expired. Please sign in with your email and password again.'
      );
    }
    return { userId: payload.sub, email: payload.email };
  }

  public completeTwoFactorChallenge(input: {
    challengeToken: string;
    code: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): TokenPair {
    const cfg = this.config.get();
    const { userId } = this.verifyTwoFactorChallengeTokenOnly(input.challengeToken);
    const rawUser = this.identity.findRawById(userId);
    if (!rawUser || rawUser.status !== 'ACTIVE' || !rawUser.emailVerified || !rawUser.twoFactorEnabled) {
      throw new ApiError(
        401,
        'INVALID_TWO_FACTOR_CHALLENGE',
        'Your verification session is no longer valid. Please sign in again.'
      );
    }

    const code = input.code.trim();
    let verified = false;
    let usedRecoveryCode = false;

    if (rawUser.twoFactorMethod === 'EMAIL_OTP' && /^\d{6}$/.test(code)) {
      verified = this.verifyTwoFactorEmailOtpCode(rawUser, code);
    }

    if (!verified && rawUser.twoFactorSecretEncrypted && /^\d{6}$/.test(code)) {
      try {
        const secret = decryptSecret(rawUser.twoFactorSecretEncrypted, cfg.twoFactorEncryptionKey);
        verified = verifyTotpCode(secret, code);
      } catch {
        verified = false;
      }
    }

    if (!verified) {
      const recoveryHash = hashRecoveryCode(code, cfg.refreshTokenPepper);
      if (this.identity.consumeTwoFactorRecoveryCode(rawUser.id, recoveryHash)) {
        verified = true;
        usedRecoveryCode = true;
      }
    }

    if (!verified) {
      this.audit.record({
        organizationId: null,
        schoolId: null,
        campusId: null,
        actorUserId: rawUser.id,
        action: 'auth.two_factor_failed',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: {},
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      throw new ApiError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid 2FA verification or recovery code.');
    }

    const user = this.identity.getSafeUser(rawUser.id);
    const result = this.db.transaction(() => {
      if (usedRecoveryCode) {
        this.audit.record({
          organizationId: null,
          schoolId: null,
          campusId: null,
          actorUserId: user.id,
          action: 'auth.two_factor_recovery_used',
          entityType: 'user',
          entityId: user.id,
          metadata: {},
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      const tokens = this.issueSessionTokens({
        user,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.login',
        entityType: 'session',
        entityId: tokens.sessionId,
        metadata: { email: user.email, twoFactorVerified: true, usedRecoveryCode },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'UserLoggedIn',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: user.id,
        organizationId: primaryCtx?.organizationId ?? null,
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

    if (this.mail?.isConfigured()) {
      void this.mail.sendSignInAlertEmail({
        to: result.user.email,
        fullName: result.user.fullName,
        ip: input.ip,
        userAgent: input.userAgent,
        twoFactorVerified: true,
        baseUrl: input.baseUrl,
      });
    }

    return result;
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
    const otpauthUri = buildOtpAuthUri('Darasa360°', user.email, secret);
    return { secret, otpauthUri, issuer: 'Darasa360°' };
  }

  public beginTwoFactorEmailOtpEnroll(input: {
    userId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): {
    sent: true;
    email: string;
    expiresInMinutes: number;
    emailDeliveryConfigured: boolean;
    previewOtp?: string;
  } {
    const user = this.identity.getSafeUser(input.userId);
    const dispatched = this.issueTwoFactorEmailOtp(user.id, user.email, user.fullName, 'setup');

    this.audit.record({
      organizationId: null,
      schoolId: null,
      campusId: null,
      actorUserId: user.id,
      action: 'auth.two_factor_email_otp_sent',
      entityType: 'user',
      entityId: user.id,
      metadata: { email: user.email, purpose: 'setup' },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return dispatched;
  }

  public confirmTwoFactorEnroll(input: {
    userId: string;
    code: string;
    method?: TwoFactorMethod;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): { user: SafeUser; recoveryCodes: string[] } {
    const cfg = this.config.get();
    const method: TwoFactorMethod = input.method ?? 'TOTP';
    const rawUser = this.identity.findRawById(input.userId);
    if (!rawUser) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }

    if (method === 'EMAIL_OTP') {
      if (!rawUser.twoFactorEmailOtpHash) {
        throw new ApiError(
          400,
          'TWO_FACTOR_NOT_STARTED',
          'Send a verification code to your email before confirming.'
        );
      }
      if (!this.verifyTwoFactorEmailOtpCode(rawUser, input.code, true)) {
        throw new ApiError(
          400,
          'INVALID_TWO_FACTOR_CODE',
          'Verification code did not match or has expired. Request a new code and try again.'
        );
      }
    } else {
      if (!rawUser.twoFactorSecretEncrypted) {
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
    }

    const result = this.db.transaction(() => {
      const recoveryCodes = generateRecoveryCodes(8);
      const hashes = recoveryCodes.map((c) => hashRecoveryCode(c, cfg.refreshTokenPepper));
      const updated = this.identity.enableTwoFactor(rawUser.id, hashes, method);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(rawUser.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: rawUser.id,
        action: 'auth.two_factor_enabled',
        entityType: 'user',
        entityId: rawUser.id,
        metadata: { method, recoveryCodesIssued: recoveryCodes.length },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'TwoFactorEnabled',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: rawUser.id,
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        payload: { method },
      });

      return { user: updated, recoveryCodes };
    });

    if (this.mail?.isConfigured()) {
      void this.mail.sendTwoFactorChangedEmail({
        to: result.user.email,
        fullName: result.user.fullName,
        enabled: true,
        method,
        baseUrl: input.baseUrl,
      });
    }

    return result;
  }

  private issueTwoFactorEmailOtp(
    userId: string,
    email: string,
    fullName: string,
    purpose: 'setup' | 'login'
  ): {
    sent: true;
    email: string;
    expiresInMinutes: number;
    emailDeliveryConfigured: boolean;
    previewOtp?: string;
  } {
    const cfg = this.config.get();
    const emailDeliveryConfigured = Boolean(this.mail?.isConfigured());
    const otp = generateNumericOtp(6);
    const otpHash = hashEmailOtp(email, `2fa:${otp}`, cfg.refreshTokenPepper);
    const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MS).toISOString();

    this.identity.setPendingTwoFactorEmailOtp(userId, otpHash, expiresAt);
    this.twoFactorEmailOtpFailures.delete(userId);

    if (emailDeliveryConfigured) {
      void this.mail!.sendTwoFactorOtpEmail({
        to: email,
        fullName,
        otp,
        expiresInMinutes: EMAIL_OTP_TTL_MINUTES,
        purpose,
      });
    }

    return {
      sent: true,
      email,
      expiresInMinutes: EMAIL_OTP_TTL_MINUTES,
      emailDeliveryConfigured,
      ...(cfg.nodeEnv !== 'production' && !emailDeliveryConfigured ? { previewOtp: otp } : {}),
    };
  }

  private verifyTwoFactorEmailOtpCode(
    rawUser: {
      id: string;
      email: string;
      twoFactorEmailOtpHash?: string | null;
      twoFactorEmailOtpExpiresAt?: string | null;
    },
    code: string,
    throwDetailed = false
  ): boolean {
    const cfg = this.config.get();
    if (!rawUser.twoFactorEmailOtpHash || !rawUser.twoFactorEmailOtpExpiresAt) {
      return false;
    }
    if (new Date(rawUser.twoFactorEmailOtpExpiresAt).getTime() <= Date.now()) {
      this.twoFactorEmailOtpFailures.delete(rawUser.id);
      this.identity.clearTwoFactorEmailOtp(rawUser.id);
      if (throwDetailed) {
        throw new ApiError(
          400,
          'TWO_FACTOR_OTP_EXPIRED',
          'That verification code has expired. Request a new code to continue.'
        );
      }
      return false;
    }

    const expectedHash = hashEmailOtp(rawUser.email, `2fa:${code.trim()}`, cfg.refreshTokenPepper);
    if (!timingSafeHexEqual(rawUser.twoFactorEmailOtpHash, expectedHash)) {
      const nextFailures = (this.twoFactorEmailOtpFailures.get(rawUser.id) ?? 0) + 1;
      if (nextFailures >= EMAIL_OTP_MAX_ATTEMPTS) {
        this.twoFactorEmailOtpFailures.delete(rawUser.id);
        this.identity.clearTwoFactorEmailOtp(rawUser.id);
        if (throwDetailed) {
          throw new ApiError(
            429,
            'TWO_FACTOR_OTP_LOCKED',
            'Too many incorrect codes. Request a new code to continue.'
          );
        }
        return false;
      }
      this.twoFactorEmailOtpFailures.set(rawUser.id, nextFailures);
      if (throwDetailed) {
        const remaining = EMAIL_OTP_MAX_ATTEMPTS - nextFailures;
        throw new ApiError(
          400,
          'INVALID_TWO_FACTOR_CODE',
          `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        );
      }
      return false;
    }

    this.twoFactorEmailOtpFailures.delete(rawUser.id);
    this.identity.clearTwoFactorEmailOtp(rawUser.id);
    return true;
  }

  public disableTwoFactor(input: {
    userId: string;
    password: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
    baseUrl?: string | null;
  }): SafeUser {
    const user = this.identity.getSafeUser(input.userId);
    const verified = this.identity.verifyCredentials(user.email, input.password);
    if (!verified) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }

    const updated = this.db.transaction(() => {
      const updated = this.identity.disableTwoFactor(user.id);
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.two_factor_disabled',
        entityType: 'user',
        entityId: user.id,
        metadata: {},
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.events.emit({
        name: 'TwoFactorDisabled',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: user.id,
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        payload: {},
      });

      return updated;
    });

    if (this.mail?.isConfigured()) {
      void this.mail.sendTwoFactorChangedEmail({
        to: updated.email,
        fullName: updated.fullName,
        enabled: false,
        baseUrl: input.baseUrl,
      });
    }

    return updated;
  }

  /**
   * Validates refresh token, rotates it atomically, and detects reuse.
   * Reusing an already-rotated token immediately revokes the entire session (ADR-008).
   */
  public refresh(input: {
    refreshToken: string;
    requestId: string;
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
          organizationId: null,
          schoolId: null,
          campusId: null,
          actorUserId: session.userId,
          action: 'auth.refresh_token_reused',
          entityType: 'session',
          entityId: session.id,
          metadata: { reusedTokenId: stored.id, actionTaken: 'session_revoked' },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      });

      this.events.emit({
        name: 'RefreshTokenReused',
        occurredAt: new Date().toISOString(),
        requestId: input.requestId,
        actorUserId: session.userId,
        organizationId: null,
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
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): void {
    this.db.transaction(() => {
      this.identity.revokeSession(input.sessionId);
      this.audit.record({
        organizationId: null,
        schoolId: null,
        campusId: null,
        actorUserId: input.userId,
        action: 'auth.logout',
        entityType: 'session',
        entityId: input.sessionId,
        metadata: {},
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public changePassword(input: {
    userId: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { user: SafeUser } {
    const rawUser = this.identity.findRawById(input.userId);
    if (!rawUser || rawUser.status !== 'ACTIVE') {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    const verified = this.identity.verifyCredentials(rawUser.email, input.currentPassword);
    if (!verified) {
      throw new ApiError(401, 'INVALID_CURRENT_PASSWORD', 'Current or temporary password is incorrect.');
    }
    if (input.currentPassword === input.newPassword) {
      throw new ApiError(
        400,
        'PASSWORD_REUSE',
        'New password must be different from your current password.'
      );
    }

    const updated = this.db.transaction(() => {
      const user = this.identity.updatePassword(rawUser.id, input.newPassword, {
        clearMustChangePassword: true,
      });
      const primaryCtx = this.memberships.getAuthorizedContextsForUser(user.id)[0] ?? null;

      this.audit.record({
        organizationId: primaryCtx?.organizationId ?? null,
        schoolId: primaryCtx?.schoolId ?? null,
        campusId: primaryCtx?.campusId ?? null,
        actorUserId: user.id,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
        metadata: {
          sessionId: input.sessionId,
          clearedMustChangePassword: Boolean(rawUser.mustChangePassword),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return user;
    });

    return { user: updated };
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
