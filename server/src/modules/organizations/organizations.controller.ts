import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  availabilityCheckSchema,
  branchExportQuerySchema,
  campusDocumentSchema,
  createCampusSchema,
  createSchoolSchema,
  createOrganizationSchema,
  deactivateCampusSchema,
  organizationDocumentSchema,
  organizationExportQuerySchema,
  schoolDocumentSchema,
  schoolExportQuerySchema,
  sendSchoolEmailOtpSchema,
  sendSchoolPhoneOtpSchema,
  updateCampusSchema,
  updateSchoolSchema,
  updateOrganizationSchema,
  verifySchoolEmailOtpSchema,
  verifySchoolPhoneOtpSchema,
} from './organizations.schema.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  parseExportDate,
  sanitizeExportFilename,
  type ExportColumnDef,
} from '../../common/utils/export.helpers.ts';
import type {
  CampusRecord,
  OrganizationSchoolStructure,
  SchoolRecord,
  OrganizationRecord,
} from './organizations.types.ts';
import type { ConfigService } from '../../config/config.service.ts';
import { generateNumericOtp, hashEmailOtp, timingSafeHexEqual } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import {
  VerifiedContactLedger,
  normalizeCodeKey,
  normalizeEmailKey,
  normalizeNameKey,
  normalizePhoneCanonical,
  normalizeRegCodeKey,
} from '../../common/utils/uniqueness.ts';
import type { AuthzService } from '../authz/index.ts';
import type { IdentityService } from '../identity/index.ts';
import type { MailService } from '../mail/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { OrganizationsService } from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';
import {
  CONTACT_OTP_MAX_ATTEMPTS as SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  CONTACT_OTP_TTL_MINUTES as SCHOOL_EMAIL_OTP_TTL_MINUTES,
  CONTACT_OTP_TTL_MS as SCHOOL_EMAIL_OTP_TTL_MS,
  CONTACT_RESEND_COOLDOWN_MS as SCHOOL_EMAIL_RESEND_COOLDOWN_MS,
  getContactVerificationPolicy,
  signEmailVerificationProof as signSchoolEmailProof,
  signPhoneVerificationProof as signSchoolPhoneProof,
  verifyEmailVerificationProof as verifySchoolEmailProof,
  verifyPhoneVerificationProof as verifySchoolPhoneProof,
} from '../../common/utils/contact-verification.ts';
import {
  assertValidMpesaPhone,
  parseMpesaPhone,
} from '../../common/utils/phone.ts';

interface PendingSchoolEmailOtp {
  hash: string;
  expiresAtMs: number;
  lastSentAtMs: number;
  attempts: number;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class OrganizationsController {
  private readonly pendingSchoolEmailOtps = new Map<string, PendingSchoolEmailOtp>();
  private readonly pendingSchoolPhoneOtps = new Map<string, PendingSchoolEmailOtp>();
  private readonly verifiedContacts = new VerifiedContactLedger();
  private readonly availabilityLimiter = new SlidingWindowRateLimiter(60_000, 120);

  constructor(
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.ORGANIZATIONS) private readonly organizations: OrganizationsService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService
  ) {}

  private getVerificationPolicy() {
    return getContactVerificationPolicy(this.db);
  }

  @Post('availability/check')
  @HttpCode(200)
  checkAvailability(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const rate = this.availabilityLimiter.check(`avail:${ctx.userId}`);
    if (!rate.allowed) {
      throw new ApiError(
        429,
        'RATE_LIMITED',
        `Too many availability checks. Please wait ${rate.retryAfterSeconds}s and try again.`
      );
    }

    const body = availabilityCheckSchema.parse(rawBody);
    if (!ctx.isPlatformAdmin) {
      if (body.parentOrganizationId) {
        this.authz.assertOrganizationAccess(ctx, body.parentOrganizationId);
      }
      if (body.excludeOrganizationId) {
        this.authz.assertOrganizationAccess(ctx, body.excludeOrganizationId);
      }
      if (body.excludeSchoolId) {
        this.authz.assertSchoolAccess(ctx, body.excludeSchoolId);
      }
    }
    const shouldCheckUnique = body.checkUnique !== false;
    const uniqueness = shouldCheckUnique
      ? this.organizations.checkFieldAvailability({
          field: body.field,
          value: body.value,
          excludeOrganizationId: body.excludeOrganizationId,
          excludeSchoolId: body.excludeSchoolId,
          parentOrganizationId: body.parentOrganizationId,
        })
      : { available: true };

    const isEmailField =
      body.field === 'email' || body.field === 'orgEmail' || body.field === 'schoolEmail';
    const isPhoneField =
      body.field === 'phone' || body.field === 'orgPhone' || body.field === 'schoolPhone';

    const response: {
      field: string;
      available: boolean;
      code?: string;
      message?: string;
      verified?: boolean;
      verificationToken?: string;
    } = {
      field: body.field,
      available: uniqueness.available,
      ...(uniqueness.code ? { code: uniqueness.code } : {}),
      ...(uniqueness.message ? { message: uniqueness.message } : {}),
    };

    const jwtSecret = this.config.get().jwtAccessSecret;
    if (isEmailField) {
      const normalizedEmail = normalizeEmailKey(body.value);
      let isVerifiedForUser = this.verifiedContacts.isEmailVerified(ctx.userId, normalizedEmail);
      if (!isVerifiedForUser) {
        try {
          const safeUser = this.identity.getSafeUser(ctx.userId);
          if (
            safeUser.emailVerifiedAt &&
            normalizeEmailKey(safeUser.email) === normalizedEmail
          ) {
            isVerifiedForUser = true;
          }
        } catch {
          // Ignore lookup errors — keep unverified
        }
      }
      response.verified = isVerifiedForUser;
      if (isVerifiedForUser && uniqueness.available) {
        response.verificationToken = signSchoolEmailProof(
          ctx.userId,
          normalizedEmail,
          jwtSecret
        );
      }
    } else if (isPhoneField) {
      const parsedPhone = parseMpesaPhone(body.value);
      const isVerifiedForUser =
        Boolean(parsedPhone) &&
        this.verifiedContacts.isPhoneVerified(ctx.userId, body.value);
      response.verified = isVerifiedForUser;
      if (parsedPhone && isVerifiedForUser && uniqueness.available) {
        response.verificationToken = signSchoolPhoneProof(
          ctx.userId,
          parsedPhone.e164,
          jwtSecret
        );
      }
      if (parsedPhone) {
        return { ...response, mpesaPhone: parsedPhone.mpesa, formattedPhone: parsedPhone.display };
      }
    }

    return response;
  }

  @Post('schools/email-verification/send')
  @HttpCode(200)
  async sendSchoolEmailVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    if (!this.getVerificationPolicy().requireEmail) {
      throw new ApiError(
        403,
        'SCHOOL_EMAIL_VERIFICATION_DISABLED',
        'School email verification is currently disabled in Workspace settings.'
      );
    }
    const ctx = getAuthContext(req);
    const body = sendSchoolEmailOtpSchema.parse(rawBody);
    const normalizedEmail = body.email.trim().toLowerCase();
    const key = `${ctx.userId}:${normalizedEmail}`;
    const now = Date.now();

    const existing = this.pendingSchoolEmailOtps.get(key);
    if (existing && now - existing.lastSentAtMs < SCHOOL_EMAIL_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((SCHOOL_EMAIL_RESEND_COOLDOWN_MS - (now - existing.lastSentAtMs)) / 1000);
      throw new ApiError(
        429,
        'SCHOOL_EMAIL_OTP_COOLDOWN',
        `Please wait ${waitSec}s before requesting another code.`
      );
    }

    const cfg = this.config.get();
    const otp = generateNumericOtp(6);
    const hash = hashEmailOtp(`school:${ctx.userId}:${normalizedEmail}`, otp, cfg.refreshTokenPepper);
    this.pendingSchoolEmailOtps.set(key, {
      hash,
      expiresAtMs: now + SCHOOL_EMAIL_OTP_TTL_MS,
      lastSentAtMs: now,
      attempts: 0,
    });

    const emailDeliveryConfigured = this.mail.isConfigured();
    if (emailDeliveryConfigured) {
      const owner = this.identity.getSafeUser(ctx.userId);
      const sendResult = await this.mail.sendSchoolEmailOtp({
        to: normalizedEmail,
        recipientName: owner.fullName,
        schoolName: body.schoolName,
        otp,
        expiresInMinutes: SCHOOL_EMAIL_OTP_TTL_MINUTES,
      });
      if (!sendResult.sent) {
        this.pendingSchoolEmailOtps.delete(key);
        throw new ApiError(
          502,
          'SCHOOL_EMAIL_OTP_SEND_FAILED',
          'Unable to send the verification code to this email address. Please try again.'
        );
      }
    }

    return {
      sent: true,
      email: normalizedEmail,
      expiresInMinutes: SCHOOL_EMAIL_OTP_TTL_MINUTES,
      resendCooldownSeconds: Math.round(SCHOOL_EMAIL_RESEND_COOLDOWN_MS / 1000),
      emailDeliveryConfigured,
      ...(cfg.nodeEnv !== 'production' && !emailDeliveryConfigured
        ? { previewOtp: otp }
        : {}),
    };
  }

  @Post('schools/email-verification/confirm')
  @HttpCode(200)
  confirmSchoolEmailVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = verifySchoolEmailOtpSchema.parse(rawBody);
    const normalizedEmail = body.email.trim().toLowerCase();
    const key = `${ctx.userId}:${normalizedEmail}`;
    const record = this.pendingSchoolEmailOtps.get(key);

    if (!record) {
      throw new ApiError(
        400,
        'SCHOOL_EMAIL_OTP_NOT_FOUND',
        'No active verification code found. Click Verify to request a new code.'
      );
    }

    if (Date.now() > record.expiresAtMs) {
      this.pendingSchoolEmailOtps.delete(key);
      throw new ApiError(
        400,
        'SCHOOL_EMAIL_OTP_EXPIRED',
        'This verification code has expired. Click Resend for a new code.'
      );
    }

    const cfg = this.config.get();
    const candidateHash = hashEmailOtp(
      `school:${ctx.userId}:${normalizedEmail}`,
      body.otp,
      cfg.refreshTokenPepper
    );

    if (!timingSafeHexEqual(candidateHash, record.hash)) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= SCHOOL_EMAIL_OTP_MAX_ATTEMPTS) {
        this.pendingSchoolEmailOtps.delete(key);
        throw new ApiError(
          429,
          'SCHOOL_EMAIL_OTP_LOCKED',
          'Too many incorrect attempts. Click Resend to request a new code.'
        );
      }
      record.attempts = nextAttempts;
      const remaining = SCHOOL_EMAIL_OTP_MAX_ATTEMPTS - nextAttempts;
      throw new ApiError(
        400,
        'SCHOOL_EMAIL_OTP_INVALID',
        `Incorrect verification code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`
      );
    }

    this.pendingSchoolEmailOtps.delete(key);
    this.verifiedContacts.recordEmail(ctx.userId, normalizedEmail);
    const verificationToken = signSchoolEmailProof(ctx.userId, normalizedEmail, cfg.jwtAccessSecret);
    return {
      verified: true,
      email: normalizedEmail,
      verifiedAt: new Date().toISOString(),
      verificationToken,
    };
  }

  @Post('schools/phone-verification/send')
  @HttpCode(200)
  sendSchoolPhoneVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    if (!this.getVerificationPolicy().requirePhone) {
      throw new ApiError(
        403,
        'SCHOOL_PHONE_VERIFICATION_DISABLED',
        'School phone verification is currently disabled in Workspace settings.'
      );
    }
    const ctx = getAuthContext(req);
    const body = sendSchoolPhoneOtpSchema.parse(rawBody);
    const parsedPhone = assertValidMpesaPhone(body.phoneNumber);
    const normalizedPhone = parsedPhone.e164;
    const key = `${ctx.userId}:${normalizedPhone}`;
    const now = Date.now();

    const existing = this.pendingSchoolPhoneOtps.get(key);
    if (existing && now - existing.lastSentAtMs < SCHOOL_EMAIL_RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((SCHOOL_EMAIL_RESEND_COOLDOWN_MS - (now - existing.lastSentAtMs)) / 1000);
      throw new ApiError(
        429,
        'SCHOOL_PHONE_OTP_COOLDOWN',
        `Please wait ${waitSec}s before requesting another code.`
      );
    }

    const cfg = this.config.get();
    const otp = generateNumericOtp(6);
    const hash = hashEmailOtp(`school-phone:${ctx.userId}:${normalizedPhone}`, otp, cfg.refreshTokenPepper);
    this.pendingSchoolPhoneOtps.set(key, {
      hash,
      expiresAtMs: now + SCHOOL_EMAIL_OTP_TTL_MS,
      lastSentAtMs: now,
      attempts: 0,
    });

    const smsDeliveryConfigured = false;
    return {
      sent: true,
      phoneNumber: parsedPhone.display,
      mpesaPhone: parsedPhone.mpesa,
      expiresInMinutes: SCHOOL_EMAIL_OTP_TTL_MINUTES,
      resendCooldownSeconds: Math.round(SCHOOL_EMAIL_RESEND_COOLDOWN_MS / 1000),
      smsDeliveryConfigured,
      ...(cfg.nodeEnv !== 'production' && !smsDeliveryConfigured
        ? { previewOtp: otp }
        : {}),
    };
  }

  @Post('schools/phone-verification/confirm')
  @HttpCode(200)
  confirmSchoolPhoneVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = verifySchoolPhoneOtpSchema.parse(rawBody);
    const parsedPhone = assertValidMpesaPhone(body.phoneNumber);
    const normalizedPhone = parsedPhone.e164;
    const key = `${ctx.userId}:${normalizedPhone}`;
    const record = this.pendingSchoolPhoneOtps.get(key);

    if (!record) {
      throw new ApiError(
        400,
        'SCHOOL_PHONE_OTP_NOT_FOUND',
        'No active verification code found. Click Verify to request a new code.'
      );
    }

    if (Date.now() > record.expiresAtMs) {
      this.pendingSchoolPhoneOtps.delete(key);
      throw new ApiError(
        400,
        'SCHOOL_PHONE_OTP_EXPIRED',
        'This verification code has expired. Click Resend for a new code.'
      );
    }

    const cfg = this.config.get();
    const candidateHash = hashEmailOtp(
      `school-phone:${ctx.userId}:${normalizedPhone}`,
      body.otp,
      cfg.refreshTokenPepper
    );

    if (!timingSafeHexEqual(candidateHash, record.hash)) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= SCHOOL_EMAIL_OTP_MAX_ATTEMPTS) {
        this.pendingSchoolPhoneOtps.delete(key);
        throw new ApiError(
          429,
          'SCHOOL_PHONE_OTP_LOCKED',
          'Too many incorrect attempts. Click Resend to request a new code.'
        );
      }
      record.attempts = nextAttempts;
      const remaining = SCHOOL_EMAIL_OTP_MAX_ATTEMPTS - nextAttempts;
      throw new ApiError(
        400,
        'SCHOOL_PHONE_OTP_INVALID',
        `Incorrect verification code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining.`
      );
    }

    this.pendingSchoolPhoneOtps.delete(key);
    this.verifiedContacts.recordPhone(ctx.userId, parsedPhone.e164);
    const verificationToken = signSchoolPhoneProof(ctx.userId, parsedPhone.e164, cfg.jwtAccessSecret);
    return {
      verified: true,
      phoneNumber: parsedPhone.display,
      mpesaPhone: parsedPhone.mpesa,
      verifiedAt: new Date().toISOString(),
      verificationToken,
    };
  }

  @Post('onboarding/seed-sample')
  @HttpCode(201)
  seedSample(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin && this.memberships.getAuthorizedContextsForUser(ctx.userId).length > 0) {
      this.authz.assertPermission(ctx, 'organization.create');
    }
    return this.db.transaction(() => {
      const organization = this.organizations.createOrganization({
        name: 'Rift Valley Education Group',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addOrganizationMembership({
        organizationId: organization.id,
        userId: ctx.userId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const standalone = this.organizations.createSchool({
        organizationId: organization.id,
        name: 'Mlimani Preparatory',
        code: 'MLM-01',
        operatingModel: 'STANDALONE',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const multi = this.organizations.createSchool({
        organizationId: organization.id,
        name: 'Savanna Academy',
        code: 'SAV-01',
        operatingModel: 'MULTI_CAMPUS',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const westlands = this.organizations.createCampus({
        organizationId: organization.id,
        schoolId: multi.school.id,
        name: 'Westlands Branch',
        code: 'WST',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const karen = this.organizations.createCampus({
        organizationId: organization.id,
        schoolId: multi.school.id,
        name: 'Karen Branch',
        code: 'KRN',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addSchoolMembership({
        organizationId: organization.id,
        schoolId: standalone.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      this.memberships.addSchoolMembership({
        organizationId: organization.id,
        schoolId: multi.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      return {
        organization,
        schools: [standalone.school, multi.school],
        campuses: [standalone.defaultCampus, multi.defaultCampus, westlands, karen],
      };
    });
  }

  @Post('organizations')
  @HttpCode(201)
  createOrganization(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin && this.memberships.getAuthorizedContextsForUser(ctx.userId).length > 0) {
      this.authz.assertPermission(ctx, 'organization.create');
    }
    const body = createOrganizationSchema.parse(rawBody);
    const parsedOrgPhone = assertValidMpesaPhone(body.phoneNumber, 'Organization phone number');
    const jwtSecret = this.config.get().jwtAccessSecret;
    const verificationPolicy = this.getVerificationPolicy();
    if (verificationPolicy.requirePhone) {
      if (!verifySchoolPhoneProof(body.phoneVerificationToken, ctx.userId, parsedOrgPhone.e164, jwtSecret)) {
        throw new ApiError(
          400,
          'ORG_PHONE_NOT_VERIFIED',
          `Verify the organization phone number "${parsedOrgPhone.display}" with an OTP code before creating the organization.`
        );
      }
    }
    const orgEmail = (body.email ?? '').trim().toLowerCase();
    if (verificationPolicy.requireEmail) {
      if (!verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, orgEmail, jwtSecret)) {
        throw new ApiError(
          400,
          'ORG_EMAIL_NOT_VERIFIED',
          `Verify the organization email "${orgEmail}" with an OTP code before creating the organization.`
        );
      }
    }
    const initialSchools = body.initialSchools ?? [];
    const seenSchoolNames = new Set<string>();
    const seenSchoolCodes = new Set<string>();
    const seenSchoolEmails = new Set<string>();
    const seenSchoolPhones = new Set<string>();
    const seenRegNumbers = new Set<string>();
    const seenNemis = new Set<string>();
    const seenKnec = new Set<string>();
    const orgEmailKey = normalizeEmailKey(orgEmail);
    const orgPhoneKey = normalizePhoneCanonical(body.phoneNumber);
    for (const [index, s] of initialSchools.entries()) {
      const nameKey = normalizeNameKey(s.name);
      if (seenSchoolNames.has(nameKey)) {
        throw new ApiError(409, 'SCHOOL_NAME_EXISTS', `Duplicate school name "${s.name.trim()}" in this submission.`);
      }
      seenSchoolNames.add(nameKey);

      const codeKey = normalizeCodeKey(s.code);
      if (seenSchoolCodes.has(codeKey)) {
        throw new ApiError(409, 'SCHOOL_CODE_EXISTS', `Duplicate school code "${codeKey}" in this submission.`);
      }
      seenSchoolCodes.add(codeKey);

      const emailKey = normalizeEmailKey(s.email);
      if (emailKey) {
        if (index > 0 && orgEmailKey && emailKey === orgEmailKey) {
          throw new ApiError(
            409,
            'ORG_EMAIL_RESERVED_FOR_INITIAL_SCHOOL',
            'Only the initial school in this organization can use the organization email address. Use a unique email for additional schools.'
          );
        }
        if (seenSchoolEmails.has(emailKey)) {
          throw new ApiError(409, 'EMAIL_ALREADY_REGISTERED', `Duplicate school email "${emailKey}" in this submission.`);
        }
        seenSchoolEmails.add(emailKey);
      }

      const phoneKey = s.phoneNumber?.trim()
        ? assertValidMpesaPhone(s.phoneNumber, `School "${s.name.trim()}" phone number`).e164
        : '';
      if (phoneKey) {
        if (index > 0 && orgPhoneKey && phoneKey === orgPhoneKey) {
          throw new ApiError(
            409,
            'ORG_PHONE_RESERVED_FOR_INITIAL_SCHOOL',
            'Only the initial school in this organization can use the organization phone number. Use a unique phone number for additional schools.'
          );
        }
        if (seenSchoolPhones.has(phoneKey)) {
          throw new ApiError(409, 'PHONE_ALREADY_REGISTERED', `Duplicate school phone number in this submission.`);
        }
        seenSchoolPhones.add(phoneKey);
      }

      const regKey = normalizeRegCodeKey(s.registrationNumber);
      if (regKey) {
        if (seenRegNumbers.has(regKey)) {
          throw new ApiError(409, 'SCHOOL_REG_NUMBER_EXISTS', `Duplicate registration / MoE number "${regKey}" in this submission.`);
        }
        seenRegNumbers.add(regKey);
      }

      const nemisKey = normalizeRegCodeKey(s.nemisNumber);
      if (nemisKey) {
        if (seenNemis.has(nemisKey)) {
          throw new ApiError(409, 'SCHOOL_NEMIS_EXISTS', `Duplicate NEMIS code "${nemisKey}" in this submission.`);
        }
        seenNemis.add(nemisKey);
      }

      const knecKey = normalizeRegCodeKey(s.knecCentreNumber);
      if (knecKey) {
        if (seenKnec.has(knecKey)) {
          throw new ApiError(409, 'SCHOOL_KNEC_EXISTS', `Duplicate KNEC centre code "${knecKey}" in this submission.`);
        }
        seenKnec.add(knecKey);
      }
    }

    for (const schoolInput of initialSchools) {
      if (verificationPolicy.requireEmail) {
        const email = (schoolInput.email ?? '').trim().toLowerCase();
        if (!verifySchoolEmailProof(schoolInput.emailVerificationToken, ctx.userId, email, jwtSecret)) {
          throw new ApiError(
            400,
            'SCHOOL_EMAIL_NOT_VERIFIED',
            `Verify the school email "${email || schoolInput.name}" with an OTP code before creating the organization.`
          );
        }
      }
      if (verificationPolicy.requirePhone) {
        const phone = (schoolInput.phoneNumber ?? '').trim();
        if (!verifySchoolPhoneProof(schoolInput.phoneVerificationToken, ctx.userId, phone, jwtSecret)) {
          throw new ApiError(
            400,
            'SCHOOL_PHONE_NOT_VERIFIED',
            `Verify the phone number "${phone || schoolInput.name}" with an OTP code before creating the organization.`
          );
        }
      }
    }
    const orgEmailVerifiedAt =
      orgEmail && verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, orgEmail, jwtSecret)
        ? new Date().toISOString()
        : null;
    const orgPhoneVerifiedAt = verifySchoolPhoneProof(
      body.phoneVerificationToken,
      ctx.userId,
      parsedOrgPhone.e164,
      jwtSecret
    )
      ? new Date().toISOString()
      : null;
    const result = this.db.transaction(() => {
      const organization = this.organizations.createOrganization({
        name: body.name,
        code: body.code,
        slug: body.slug,
        schoolStructure: body.schoolStructure,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        poAddress: body.poAddress,
        phoneNumber: body.phoneNumber,
        email: body.email,
        emailVerifiedAt: orgEmailVerifiedAt,
        phoneVerifiedAt: orgPhoneVerifiedAt,
        documents: body.documents,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      this.memberships.addOrganizationMembership({
        organizationId: organization.id,
        userId: ctx.userId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const schools = [];
      const campuses = [];
      for (const schoolInput of body.initialSchools ?? []) {
        const schoolEmail = (schoolInput.email ?? '').trim().toLowerCase();
        const schoolPhone = (schoolInput.phoneNumber ?? '').trim();
        const schoolEmailVerifiedAt =
          schoolEmail &&
          verifySchoolEmailProof(schoolInput.emailVerificationToken, ctx.userId, schoolEmail, jwtSecret)
            ? new Date().toISOString()
            : null;
        const schoolPhoneVerifiedAt =
          schoolPhone &&
          verifySchoolPhoneProof(schoolInput.phoneVerificationToken, ctx.userId, schoolPhone, jwtSecret)
            ? new Date().toISOString()
            : null;
        const out = this.organizations.createSchool({
          organizationId: organization.id,
          name: schoolInput.name,
          code: schoolInput.code,
          operatingModel: schoolInput.operatingModel,
          schoolType: schoolInput.schoolType,
          logoUrl: body.logoUrl,
          defaultCampusName: schoolInput.defaultCampusName,
          email: schoolInput.email,
          phoneNumber: schoolInput.phoneNumber,
          emailVerifiedAt: schoolEmailVerifiedAt,
          phoneVerifiedAt: schoolPhoneVerifiedAt,
          poAddress: schoolInput.poAddress,
          website: schoolInput.website,
          registrationNumber: schoolInput.registrationNumber,
          nemisNumber: schoolInput.nemisNumber,
          knecCentreNumber: schoolInput.knecCentreNumber,
          establishedYear: schoolInput.establishedYear,
          county: schoolInput.county,
          subCounty: schoolInput.subCounty,
          location: schoolInput.location,
          latitude: schoolInput.latitude,
          longitude: schoolInput.longitude,
          nearestLandmark: schoolInput.nearestLandmark,
          documents: schoolInput.documents,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        this.memberships.addSchoolMembership({
          organizationId: organization.id,
          schoolId: out.school.id,
          userId: ctx.userId,
          scope: 'SCHOOL',
          roleKey: 'school_admin',
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        schools.push(out.school);
        campuses.push(out.defaultCampus);
      }

      return { organization, schools, campuses };
    });

    if (this.mail.isConfigured()) {
      const owner = this.identity.getSafeUser(ctx.userId);
      void this.mail.sendOrganizationReadyEmail({
        to: owner.email,
        fullName: owner.fullName,
        organizationName: result.organization.name,
        organizationSlug: result.organization.slug,
        schoolStructure: result.organization.schoolStructure ?? 'MULTIPLE',
        schoolCount: result.schools.length,
        baseUrl: getRequestBaseUrl(req),
      });
    }

    return result;
  }

  @Get('platform/organizations')
  @Get('platform/organizations')
  listAllOrganizationsForPlatformAdmin(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const organizations = this.db.withRls({ currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true }, () =>
      this.db.tables.organizations
        .filter((t) => t.deletedAt === null)
        .map((t) => {
          const schoolCount = this.db.tables.schools.filter(
            (s) => s.organizationId === t.id && s.deletedAt === null
          ).length;
          const campusCount = this.db.tables.campuses.filter(
            (c) => c.organizationId === t.id && c.deletedAt === null
          ).length;
          return {
            ...t,
            schoolStructure: t.schoolStructure ?? 'MULTIPLE',
            schoolCount,
            campusCount,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    return { organizations };
  }

  private async sendOrganizationsExport(
    reply: FastifyReply,
    rows: Array<
      OrganizationRecord & {
        schoolStructure: OrganizationSchoolStructure;
        schoolCount: number;
        campusCount: number;
      }
    >,
    query: {
      format: 'csv' | 'xlsx';
      schoolStructure: 'ALL' | 'SINGLE' | 'MULTIPLE';
      status: 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
      search?: string;
    },
    meta: { title: string; fileBase: string; exportedBy: string }
  ) {
    const search = (query.search ?? '').trim().toLowerCase();
    const filtered = rows.filter((o) => {
      if (query.schoolStructure !== 'ALL' && o.schoolStructure !== query.schoolStructure) {
        return false;
      }
      if (query.status !== 'ALL' && o.status !== query.status) {
        return false;
      }
      if (!search) return true;
      return (
        o.name.toLowerCase().includes(search) ||
        o.slug.toLowerCase().includes(search) ||
        (o.motto ?? '').toLowerCase().includes(search) ||
        (o.county ?? '').toLowerCase().includes(search) ||
        (o.subCounty ?? '').toLowerCase().includes(search) ||
        (o.email ?? '').toLowerCase().includes(search) ||
        (o.phoneNumber ?? '').toLowerCase().includes(search)
      );
    });

    type ExportOrg = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportOrg>[] = [
      { header: 'Organization Name', key: 'name', width: 28, value: (o) => o.name },
      { header: 'Identifier (Slug)', key: 'slug', width: 22, value: (o) => o.slug },
      {
        header: 'School Structure',
        key: 'schoolStructure',
        width: 18,
        value: (o) => (o.schoolStructure === 'MULTIPLE' ? 'Multiple schools' : 'Single school'),
      },
      { header: 'Schools', key: 'schoolCount', width: 12, value: (o) => o.schoolCount },
      { header: 'Branches', key: 'campusCount', width: 12, value: (o) => o.campusCount },
      { header: 'Motto', key: 'motto', width: 28, value: (o) => o.motto ?? '' },
      { header: 'County', key: 'county', width: 18, value: (o) => o.county ?? '' },
      { header: 'Sub-county', key: 'subCounty', width: 20, value: (o) => o.subCounty ?? '' },
      { header: 'Address', key: 'poAddress', width: 24, value: (o) => o.poAddress ?? '' },
      { header: 'Phone Number', key: 'phoneNumber', width: 18, asText: true, value: (o) => o.phoneNumber ?? '' },
      { header: 'Email', key: 'email', width: 26, value: (o) => o.email ?? '' },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (o) =>
          o.status === 'ACTIVE' ? 'Active' : o.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Created',
        key: 'createdAt',
        width: 14,
        value: (o) => parseExportDate(o.createdAt),
      },
    ];

    const filename = sanitizeExportFilename(meta.fileBase, query.format);

    if (query.format === 'xlsx') {
      const structureLabel =
        query.schoolStructure === 'SINGLE'
          ? 'Single school'
          : query.schoolStructure === 'MULTIPLE'
            ? 'Multi-school'
            : 'All structures';
      const statusLabel =
        query.status === 'ACTIVE'
          ? 'Active'
          : query.status === 'SUSPENDED'
            ? 'Suspended'
            : query.status === 'INACTIVE'
              ? 'Inactive'
              : 'All statuses';
      const filterParts = [
        structureLabel,
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Organizations', columns, filtered, {
        title: meta.title,
        subtitle: 'Organizations Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(meta.exportedBy ? [{ label: 'By', value: meta.exportedBy }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, filtered);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  private getAuthorizedOrganizationsForUser(ctx: ReturnType<typeof getAuthContext>) {
    if (ctx.isPlatformAdmin) {
      return this.db.withRls({ currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true }, () =>
        this.db.tables.organizations
          .filter((t) => t.deletedAt === null)
          .map((t) => {
            const schoolCount = this.db.tables.schools.filter(
              (s) => s.organizationId === t.id && s.deletedAt === null
            ).length;
            const campusCount = this.db.tables.campuses.filter(
              (c) => c.organizationId === t.id && c.deletedAt === null
            ).length;
            return {
              ...t,
              schoolStructure: t.schoolStructure ?? 'MULTIPLE',
              schoolCount,
              campusCount,
              canEdit: true,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    }
    if (ctx.isDevRoleOverride) {
      if (!ctx.organizationId) return [];
      const organization = this.organizations.getOrganizationById(ctx.organizationId);
      if (!organization) return [];
      const schools = this.organizations.listSchoolsByOrganization(organization.id);
      const visibleSchools =
        ctx.scope === 'ORGANIZATION'
          ? schools
          : schools.filter((s) => s.id === ctx.schoolId || ctx.authorizedSchoolIds.includes(s.id));
      const campusCount = visibleSchools.reduce((sum, s) => {
        const allowedCampusIds =
          ctx.scope === 'ORGANIZATION' || (ctx.scope === 'SCHOOL' && ctx.schoolId === s.id)
            ? null
            : ctx.campusId
              ? [ctx.campusId]
              : [];
        return sum + this.organizations.listCampusesBySchool(organization.id, s.id, allowedCampusIds).length;
      }, 0);
      return [
        {
          ...organization,
          schoolStructure: organization.schoolStructure ?? 'MULTIPLE',
          schoolCount: visibleSchools.length,
          campusCount,
          canEdit: ctx.scope === 'ORGANIZATION',
        },
      ];
    }
    const userContexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const organizationScopeMap = new Map<string, { hasOrganizationScope: boolean }>();
    for (const c of userContexts) {
      const prev = organizationScopeMap.get(c.organizationId);
      organizationScopeMap.set(c.organizationId, {
        hasOrganizationScope: Boolean(prev?.hasOrganizationScope || c.scope === 'ORGANIZATION'),
      });
    }

    return Array.from(organizationScopeMap.entries())
      .map(([organizationId, meta]) => {
        const organization = this.organizations.getOrganizationById(organizationId);
        if (!organization) return null;
        const schools = this.organizations.listSchoolsByOrganization(organization.id);
        const allowedSchoolIds = new Set(
          userContexts
            .filter((c) => c.organizationId === organization.id && c.schoolId)
            .map((c) => c.schoolId!)
        );
        const visibleSchools = meta.hasOrganizationScope
          ? schools
          : schools.filter((s) => allowedSchoolIds.has(s.id));
        const campusCount = visibleSchools.reduce((sum, s) => {
          const hasSchoolWide =
            meta.hasOrganizationScope ||
            userContexts.some((c) => c.scope === 'SCHOOL' && c.schoolId === s.id);
          const allowedCampusIds = hasSchoolWide
            ? null
            : userContexts
                .filter((c) => c.schoolId === s.id && c.campusId)
                .map((c) => c.campusId!);
          return sum + this.organizations.listCampusesBySchool(organization.id, s.id, allowedCampusIds).length;
        }, 0);
        return {
          ...organization,
          schoolStructure: organization.schoolStructure ?? 'MULTIPLE',
          schoolCount: visibleSchools.length,
          campusCount,
          canEdit: ctx.isDevRoleOverride
            ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION')
            : Boolean(ctx.isPlatformAdmin || meta.hasOrganizationScope),
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  @Get('platform/organizations/export')
  @Get('platform/organizations/export')
  async exportAllOrganizationsForPlatformAdmin(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    const query = organizationExportQuerySchema.parse(rawQuery);
    const organizations = this.getAuthorizedOrganizationsForUser(ctx);
    return this.sendOrganizationsExport(reply, organizations, query, {
      title: 'Darasa360°',
      fileBase: 'darasa360-organizations',
      exportedBy: ctx.email || '',
    });
  }

  @Get('organizations/export')
  @Get('organizations/export')
  async exportMyOrganizations(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertPermission(ctx, 'organization.read');
    }
    const query = organizationExportQuerySchema.parse(rawQuery);
    const organizations = this.getAuthorizedOrganizationsForUser(ctx);
    const singleOrg = organizations.length === 1 ? organizations[0] : null;
    return this.sendOrganizationsExport(reply, organizations, query, {
      title: singleOrg?.name || 'Darasa360°',
      fileBase: singleOrg ? `${singleOrg.name}-organization` : 'organizations',
      exportedBy: ctx.email || '',
    });
  }

  @Get('organizations')
  @Get('organizations')
  listMyOrganizations(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { organizations: this.getAuthorizedOrganizationsForUser(ctx) };
  }


  @Get('organizations/:id')
  @Get('organizations/:id')
  getOrganization(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertOrganizationAccess(ctx, id);
    }
    const organization = this.organizations.getOrganizationById(id);
    if (!organization) throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    const allSchools = this.organizations.listSchoolsByOrganization(organization.id);
    const schoolCount = ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION'
      ? allSchools.length
      : allSchools.filter((s) => s.id === ctx.schoolId || ctx.authorizedSchoolIds.includes(s.id)).length;
    return { organization: { ...organization, schoolStructure: organization.schoolStructure ?? 'MULTIPLE' }, schoolCount };
  }

  @Patch('organizations/:id')
  @Patch('organizations/:id')
  updateOrganization(@Param('id') id: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const isPlatformAdmin = Boolean(ctx.isPlatformAdmin);
    if (!isPlatformAdmin) {
      this.authz.assertOrganizationAccess(ctx, id);
      if (ctx.isDevRoleOverride) {
        if (ctx.scope !== 'ORGANIZATION') {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can update organization settings.'
          );
        }
      } else {
        const organizationContexts = this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.organizationId === id && c.scope === 'ORGANIZATION');
        if (organizationContexts.length === 0) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can update organization settings.'
          );
        }
      }
    }
    const body = updateOrganizationSchema.parse(rawBody);
    const existing = this.organizations.getOrganizationById(id);
    if (!existing) {
      throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    const currentStructure = existing.schoolStructure ?? 'MULTIPLE';
    if (body.schoolStructure === 'MULTIPLE' && currentStructure === 'SINGLE' && !isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can allow multiple schools after an organization is created.'
      );
    }
    if (body.status !== undefined && body.status !== existing.status && !isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can suspend, deactivate, or reactivate an organization.'
      );
    }
    const jwtSecret = this.config.get().jwtAccessSecret;
    const targetOrganizationEmail =
      body.email !== undefined ? (body.email ?? '').trim().toLowerCase() : (existing.email ?? '').trim().toLowerCase();
    const organizationEmailVerifiedAt =
      body.emailVerificationToken &&
      targetOrganizationEmail &&
      verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, targetOrganizationEmail, jwtSecret)
        ? new Date().toISOString()
        : undefined;
    const rawOrganizationPhone =
      body.phoneNumber !== undefined ? (body.phoneNumber ?? '').trim() : (existing.phoneNumber ?? '').trim();
    const parsedTargetOrganizationPhone = rawOrganizationPhone
      ? assertValidMpesaPhone(rawOrganizationPhone, 'Organization phone number')
      : null;
    const organizationPhoneVerifiedAt =
      body.phoneVerificationToken &&
      parsedTargetOrganizationPhone &&
      verifySchoolPhoneProof(
        body.phoneVerificationToken,
        ctx.userId,
        parsedTargetOrganizationPhone.e164,
        jwtSecret
      )
        ? new Date().toISOString()
        : undefined;
    const organization = this.db.transaction(() =>
      this.organizations.updateOrganization({
        organizationId: id,
        name: body.name,
        code: body.code,
        schoolStructure: body.schoolStructure,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        poAddress: body.poAddress,
        phoneNumber: body.phoneNumber,
        email: body.email,
        emailVerifiedAt: organizationEmailVerifiedAt,
        phoneVerifiedAt: organizationPhoneVerifiedAt,
        status: body.status,
        reason: body.reason,
        actorUserId: ctx.userId,
        actorIsPlatformAdmin: isPlatformAdmin,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    const schoolCount = this.organizations.listSchoolsByOrganization(organization.id).length;
    return { organization, schoolCount };
  }

  @Post('organizations/:organizationId/schools')
  @Post('organizations/:organizationId/schools')
  @HttpCode(201)
  createSchool(
    @Param('organizationId') organizationId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertOrganizationAccess(ctx, organizationId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('school.create')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: school.create');
      }
    } else {
      const organizationContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId);
      if (!organizationContexts.some((c) => c.permissions.includes('school.create'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: school.create');
      }
    }

    const body = createSchoolSchema.parse(rawBody);
    const jwtSecret = this.config.get().jwtAccessSecret;
    const verificationPolicy = this.getVerificationPolicy();
    if (verificationPolicy.requireEmail) {
      const schoolEmail = (body.email ?? '').trim().toLowerCase();
      if (!verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, schoolEmail, jwtSecret)) {
        throw new ApiError(
          400,
          'SCHOOL_EMAIL_NOT_VERIFIED',
          `Verify the school email "${schoolEmail || body.name}" with an OTP code before creating the school.`
        );
      }
    }
    const parsedSchoolPhone = body.phoneNumber?.trim()
      ? assertValidMpesaPhone(body.phoneNumber, 'School phone number')
      : null;
    if (verificationPolicy.requirePhone) {
      if (
        !parsedSchoolPhone ||
        !verifySchoolPhoneProof(
          body.phoneVerificationToken,
          ctx.userId,
          parsedSchoolPhone.e164,
          jwtSecret
        )
      ) {
        throw new ApiError(
          400,
          'SCHOOL_PHONE_NOT_VERIFIED',
          `Verify the phone number "${parsedSchoolPhone?.display || body.name}" with an OTP code before creating the school.`
        );
      }
    }
    const schoolEmailNorm = (body.email ?? '').trim().toLowerCase();
    const schoolEmailVerifiedAt =
      schoolEmailNorm &&
      verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, schoolEmailNorm, jwtSecret)
        ? new Date().toISOString()
        : null;
    const schoolPhoneVerifiedAt =
      parsedSchoolPhone &&
      verifySchoolPhoneProof(body.phoneVerificationToken, ctx.userId, parsedSchoolPhone.e164, jwtSecret)
        ? new Date().toISOString()
        : null;
    return this.db.transaction(() => {
      const out = this.organizations.createSchool({
        organizationId,
        name: body.name,
        code: body.code,
        operatingModel: body.operatingModel,
        schoolType: body.schoolType,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        defaultCampusName: body.defaultCampusName,
        email: body.email,
        phoneNumber: body.phoneNumber,
        emailVerifiedAt: schoolEmailVerifiedAt,
        phoneVerifiedAt: schoolPhoneVerifiedAt,
        poAddress: body.poAddress,
        website: body.website,
        registrationNumber: body.registrationNumber,
        nemisNumber: body.nemisNumber,
        knecCentreNumber: body.knecCentreNumber,
        establishedYear: body.establishedYear,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        documents: body.documents,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      this.memberships.addSchoolMembership({
        organizationId,
        schoolId: out.school.id,
        userId: ctx.userId,
        scope: 'SCHOOL',
        roleKey: 'school_admin',
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return out;
    });
  }

  private getAuthorizedSchoolsForOrganization(ctx: ReturnType<typeof getAuthContext>, organizationId: string) {
    this.authz.assertOrganizationAccess(ctx, organizationId);
    const organization = this.organizations.getOrganizationById(organizationId);
    const hasOrganizationWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION')
      : this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.organizationId === organizationId)
          .some((c) => c.scope === 'ORGANIZATION');
    const allowedSchoolIds = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? new Set(ctx.schoolId ? [ctx.schoolId] : ctx.authorizedSchoolIds)
      : new Set(
          this.memberships
            .getAuthorizedContextsForUser(ctx.userId)
            .filter((c) => c.organizationId === organizationId)
            .map((c) => c.schoolId)
            .filter((id): id is string => Boolean(id))
        );

    const schools = this.organizations
      .listSchoolsByOrganization(organizationId)
      .filter((s) => hasOrganizationWide || allowedSchoolIds.has(s.id))
      .map((school) => {
        const campusCount = this.organizations.listCampusesBySchool(organizationId, school.id).length;
        return { ...school, campusCount, organizationName: organization?.name ?? '' };
      });

    return { organization, schools };
  }

  @Get('organizations/:organizationId/schools')
  @Get('organizations/:organizationId/schools')
  listSchools(@Param('organizationId') organizationId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { schools } = this.getAuthorizedSchoolsForOrganization(ctx, organizationId);
    return { schools };
  }

  @Get('organizations/:organizationId/schools/export')
  @Get('organizations/:organizationId/schools/export')
  async exportOrganizationSchools(
    @Param('organizationId') organizationId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertPermission(ctx, 'school.read');
    }
    const query = schoolExportQuerySchema.parse(rawQuery);
    const { organization, schools } = this.getAuthorizedSchoolsForOrganization(ctx, organizationId);

    const search = (query.search ?? '').trim().toLowerCase();
    const filtered: Array<SchoolRecord & { campusCount: number; organizationName: string }> =
      schools.filter((s) => {
        if (query.operatingModel !== 'ALL' && s.operatingModel !== query.operatingModel) {
          return false;
        }
        if (query.schoolType !== 'ALL' && (s.schoolType ?? 'PRIVATE') !== query.schoolType) {
          return false;
        }
        if (query.status !== 'ALL' && s.status !== query.status) {
          return false;
        }
        if (!search) return true;
        return (
          s.name.toLowerCase().includes(search) ||
          s.code.toLowerCase().includes(search) ||
          (s.county ?? '').toLowerCase().includes(search) ||
          (s.subCounty ?? '').toLowerCase().includes(search) ||
          (s.location ?? '').toLowerCase().includes(search) ||
          (s.email ?? '').toLowerCase().includes(search) ||
          (s.phoneNumber ?? '').toLowerCase().includes(search) ||
          (s.registrationNumber ?? '').toLowerCase().includes(search) ||
          (s.nemisNumber ?? '').toLowerCase().includes(search) ||
          (s.knecCentreNumber ?? '').toLowerCase().includes(search)
        );
      });

    type ExportSchool = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportSchool>[] = [
      { header: 'School Name', key: 'name', width: 28, value: (s) => s.name },
      { header: 'School Code', key: 'code', width: 14, value: (s) => s.code },
      {
        header: 'Type',
        key: 'schoolType',
        width: 12,
        value: (s) => ((s.schoolType ?? 'PRIVATE') === 'PUBLIC' ? 'Public' : 'Private'),
      },
      {
        header: 'Operating Model',
        key: 'operatingModel',
        width: 16,
        value: (s) => (s.operatingModel === 'MULTI_CAMPUS' ? 'Multi-campus' : 'Standalone'),
      },
      { header: 'Branches', key: 'campusCount', width: 12, value: (s) => s.campusCount },
      { header: 'Registration No.', key: 'registrationNumber', width: 20, asText: true, value: (s) => s.registrationNumber ?? '' },
      { header: 'NEMIS Code', key: 'nemisNumber', width: 16, asText: true, value: (s) => s.nemisNumber ?? '' },
      { header: 'KNEC Centre No.', key: 'knecCentreNumber', width: 18, asText: true, value: (s) => s.knecCentreNumber ?? '' },
      {
        header: 'Established',
        key: 'establishedYear',
        width: 13,
        value: (s) => (typeof s.establishedYear === 'number' ? s.establishedYear : ''),
      },
      { header: 'County', key: 'county', width: 18, value: (s) => s.county ?? '' },
      { header: 'Sub-county', key: 'subCounty', width: 20, value: (s) => s.subCounty ?? '' },
      { header: 'Area / Location', key: 'location', value: (s) => s.location ?? '' },
      { header: 'Nearest Landmark', key: 'nearestLandmark', value: (s) => s.nearestLandmark ?? '' },
      { header: 'Latitude', key: 'latitude', width: 14, value: (s) => (typeof s.latitude === 'number' ? s.latitude : '') },
      { header: 'Longitude', key: 'longitude', width: 14, value: (s) => (typeof s.longitude === 'number' ? s.longitude : '') },
      { header: 'Address', key: 'poAddress', value: (s) => s.poAddress ?? '' },
      { header: 'Phone Number', key: 'phoneNumber', width: 18, asText: true, value: (s) => s.phoneNumber ?? '' },
      { header: 'Email', key: 'email', width: 26, value: (s) => s.email ?? '' },
      { header: 'Website', key: 'website', width: 26, value: (s) => s.website ?? '' },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (s) =>
          s.status === 'ACTIVE' ? 'Active' : s.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Created',
        key: 'createdAt',
        width: 14,
        value: (s) => parseExportDate(s.createdAt),
      },
    ];

    const fileBase = organization?.name ? `${organization.name}-schools` : 'schools';
    const filename = sanitizeExportFilename(fileBase, query.format);

    if (query.format === 'xlsx') {
      const typeLabel =
        query.schoolType === 'PUBLIC'
          ? 'Public'
          : query.schoolType === 'PRIVATE'
            ? 'Private'
            : 'All types';
      const modelLabel =
        query.operatingModel === 'MULTI_CAMPUS'
          ? 'Multi-campus'
          : query.operatingModel === 'STANDALONE'
            ? 'Standalone'
            : 'All models';
      const statusLabel =
        query.status === 'ACTIVE'
          ? 'Active'
          : query.status === 'SUSPENDED'
            ? 'Suspended'
            : query.status === 'INACTIVE'
              ? 'Inactive'
              : 'All statuses';
      const filterParts = [
        typeLabel,
        modelLabel,
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Schools', columns, filtered, {
        title: organization?.name || 'Darasa360°',
        subtitle: 'Schools Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(ctx.email ? [{ label: 'By', value: ctx.email }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, filtered);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  private getAuthorizedBranchesForOrganization(ctx: ReturnType<typeof getAuthContext>, organizationId: string) {
    this.authz.assertOrganizationAccess(ctx, organizationId);
    const organization = this.organizations.getOrganizationById(organizationId);
    const userContexts = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? []
      : this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.organizationId === organizationId);

    const hasOrganizationWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? Boolean(ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION')
      : userContexts.some((c) => c.scope === 'ORGANIZATION');

    const allowedSchoolIds = ctx.isPlatformAdmin || ctx.isDevRoleOverride
      ? new Set(ctx.schoolId ? [ctx.schoolId] : ctx.authorizedSchoolIds)
      : new Set(
          userContexts
            .map((c) => c.schoolId)
            .filter((id): id is string => Boolean(id))
        );

    const schools = this.organizations
      .listSchoolsByOrganization(organizationId)
      .filter((s) => hasOrganizationWide || allowedSchoolIds.has(s.id))
      .map((school) => {
        const campusCount = this.organizations.listCampusesBySchool(organizationId, school.id).length;
        return { ...school, campusCount };
      });

    type BranchRow = CampusRecord & { schoolName: string; schoolCode: string };
    const branches: BranchRow[] = [];

    for (const school of schools) {
      const hasSchoolWide = ctx.isPlatformAdmin || ctx.isDevRoleOverride
        ? Boolean(
            ctx.isPlatformAdmin ||
              ctx.scope === 'ORGANIZATION' ||
              (ctx.scope === 'SCHOOL' && ctx.schoolId === school.id)
          )
        : userContexts.some(
            (c) => c.scope === 'ORGANIZATION' || (c.scope === 'SCHOOL' && c.schoolId === school.id)
          );

      const allowedCampusIds = hasSchoolWide
        ? null
        : ctx.isDevRoleOverride
          ? ctx.campusId
            ? [ctx.campusId]
            : []
          : userContexts
              .filter((c) => c.schoolId === school.id && c.campusId)
              .map((c) => c.campusId!);

      const campuses = this.organizations.listCampusesBySchool(organizationId, school.id, allowedCampusIds);
      for (const c of campuses) {
        branches.push({
          ...c,
          county: c.county ?? (c.isDefault ? school.county ?? null : null),
          subCounty: c.subCounty ?? (c.isDefault ? school.subCounty ?? null : null),
          email: c.email ?? (c.isDefault ? school.email ?? null : null),
          schoolName: school.name,
          schoolCode: school.code,
        });
      }
    }

    branches.sort((a, b) => {
      if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { organization, schools, branches };
  }

  @Get('organizations/:organizationId/branches')
  @Get('organizations/:organizationId/branches')
  listOrganizationBranches(@Param('organizationId') organizationId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.getAuthorizedBranchesForOrganization(ctx, organizationId);
  }

  @Get('organizations/:organizationId/branches/export')
  @Get('organizations/:organizationId/branches/export')
  async exportOrganizationBranches(
    @Param('organizationId') organizationId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = branchExportQuerySchema.parse(rawQuery);
    const { organization, schools, branches } = this.getAuthorizedBranchesForOrganization(ctx, organizationId);

    const search = (query.search ?? '').trim().toLowerCase();
    const filtered = branches.filter((b) => {
      if (query.schoolId && query.schoolId !== 'ALL' && b.schoolId !== query.schoolId) {
        return false;
      }
      if (query.status && query.status !== 'ALL' && b.status !== query.status) {
        return false;
      }
      if (!search) return true;
      return (
        b.name.toLowerCase().includes(search) ||
        b.code.toLowerCase().includes(search) ||
        b.schoolName.toLowerCase().includes(search) ||
        (b.county ?? '').toLowerCase().includes(search) ||
        (b.subCounty ?? '').toLowerCase().includes(search) ||
        (b.location ?? '').toLowerCase().includes(search) ||
        (b.nearestLandmark ?? '').toLowerCase().includes(search) ||
        (b.email ?? '').toLowerCase().includes(search) ||
        (b.phoneNumber ?? '').toLowerCase().includes(search) ||
        (b.poAddress ?? '').toLowerCase().includes(search)
      );
    });

    type ExportBranch = (typeof filtered)[number];
    const columns: ExportColumnDef<ExportBranch>[] = [
      { header: 'School', key: 'schoolName', value: (b) => b.schoolName },
      { header: 'School Code', key: 'schoolCode', width: 14, value: (b) => b.schoolCode },
      { header: 'Branch Name', key: 'name', value: (b) => b.name },
      { header: 'Branch Code', key: 'code', width: 14, value: (b) => b.code },
      { header: 'Type', key: 'type', width: 14, value: (b) => (b.isDefault ? 'Default HQ' : 'Campus branch') },
      { header: 'County', key: 'county', width: 18, value: (b) => b.county ?? '' },
      { header: 'Sub-county', key: 'subCounty', width: 20, value: (b) => b.subCounty ?? '' },
      { header: 'Area / Location', key: 'location', value: (b) => b.location ?? '' },
      { header: 'Nearest Landmark', key: 'nearestLandmark', value: (b) => b.nearestLandmark ?? '' },
      { header: 'Latitude', key: 'latitude', width: 14, value: (b) => (typeof b.latitude === 'number' ? b.latitude : '') },
      { header: 'Longitude', key: 'longitude', width: 14, value: (b) => (typeof b.longitude === 'number' ? b.longitude : '') },
      { header: 'Address', key: 'poAddress', value: (b) => b.poAddress ?? '' },
      { header: 'Phone Number', key: 'phoneNumber', width: 18, asText: true, value: (b) => b.phoneNumber ?? '' },
      { header: 'Email', key: 'email', width: 26, value: (b) => b.email ?? '' },
      {
        header: 'Status',
        key: 'status',
        width: 14,
        value: (b) =>
          b.status === 'ACTIVE' ? 'Active' : b.status === 'SUSPENDED' ? 'Suspended' : 'Inactive',
      },
      {
        header: 'Created',
        key: 'createdAt',
        width: 14,
        value: (b) => parseExportDate(b.createdAt),
      },
    ];

    const singleSchoolScope =
      ctx.scope === 'SCHOOL' && schools.length === 1 ? schools[0] : null;
    const entityName = singleSchoolScope?.name ?? organization?.name;
    const fileBase = entityName ? `${entityName}-branches` : 'branches';
    const filename = sanitizeExportFilename(fileBase, query.format);

    if (query.format === 'xlsx') {
      const schoolMatch =
        query.schoolId && query.schoolId !== 'ALL'
          ? schools.find((s) => s.id === query.schoolId)
          : null;
      const statusLabel =
        query.status === 'ACTIVE'
          ? 'Active'
          : query.status === 'SUSPENDED'
            ? 'Suspended'
            : query.status === 'INACTIVE'
              ? 'Inactive'
              : 'All statuses';
      const filterParts = [
        schoolMatch
          ? `School: ${schoolMatch.name}`
          : singleSchoolScope
            ? `School: ${singleSchoolScope.name}`
            : 'All schools',
        statusLabel,
        search ? `Search: "${query.search!.trim()}"` : null,
      ].filter((part): part is string => Boolean(part));

      const exportedBy = ctx.email || '';

      const buffer = await buildXlsxBuffer('Branches', columns, filtered, {
        title: entityName || 'Darasa360°',
        subtitle: 'Branches Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(filtered.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(exportedBy ? [{ label: 'By', value: exportedBy }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, filtered);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Get('schools/:schoolId')
  getSchool(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    return { school };
  }

  @Patch('schools/:schoolId')
  updateSchool(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'school.update');
    const body = updateSchoolSchema.parse(rawBody);
    const existingSchool = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!existingSchool) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    const jwtSecret = this.config.get().jwtAccessSecret;
    const targetSchoolEmail =
      body.email !== undefined
        ? (body.email ?? '').trim().toLowerCase()
        : (existingSchool.email ?? '').trim().toLowerCase();
    const schoolEmailVerifiedAt =
      body.emailVerificationToken &&
      targetSchoolEmail &&
      verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, targetSchoolEmail, jwtSecret)
        ? new Date().toISOString()
        : undefined;
    const rawSchoolPhone =
      body.phoneNumber !== undefined
        ? (body.phoneNumber ?? '').trim()
        : (existingSchool.phoneNumber ?? '').trim();
    const parsedTargetSchoolPhone = rawSchoolPhone
      ? assertValidMpesaPhone(rawSchoolPhone, 'School phone number')
      : null;
    const schoolPhoneVerifiedAt =
      body.phoneVerificationToken &&
      parsedTargetSchoolPhone &&
      verifySchoolPhoneProof(
        body.phoneVerificationToken,
        ctx.userId,
        parsedTargetSchoolPhone.e164,
        jwtSecret
      )
        ? new Date().toISOString()
        : undefined;
    const school = this.db.transaction(() =>
      this.organizations.updateSchool({
        organizationId,
        schoolId,
        name: body.name,
        operatingModel: body.operatingModel,
        schoolType: body.schoolType,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        email: body.email,
        phoneNumber: body.phoneNumber,
        emailVerifiedAt: schoolEmailVerifiedAt,
        phoneVerifiedAt: schoolPhoneVerifiedAt,
        poAddress: body.poAddress,
        website: body.website,
        registrationNumber: body.registrationNumber,
        nemisNumber: body.nemisNumber,
        knecCentreNumber: body.knecCentreNumber,
        establishedYear: body.establishedYear,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        status: body.status,
        reason: body.reason,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { school };
  }

  @Post('schools/:schoolId/campuses')
  @HttpCode(201)
  createCampus(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.isPlatformAdmin && !ctx.permissions.includes('campus.create') && ctx.scope !== 'ORGANIZATION') {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.create');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId && (c.scope === 'ORGANIZATION' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.create') || c.scope === 'ORGANIZATION')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.create');
      }
    }

    const body = createCampusSchema.parse(rawBody);
    const jwtSecret = this.config.get().jwtAccessSecret;
    const verificationPolicy = this.getVerificationPolicy();
    const campusEmailNorm = (body.email ?? '').trim().toLowerCase();
    const parsedCampusPhone = body.phoneNumber?.trim()
      ? assertValidMpesaPhone(body.phoneNumber, 'Branch phone number')
      : null;
    if (verificationPolicy.requireEmail && campusEmailNorm) {
      if (!verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, campusEmailNorm, jwtSecret)) {
        throw new ApiError(
          400,
          'CAMPUS_EMAIL_NOT_VERIFIED',
          `Verify the branch email "${campusEmailNorm}" with an OTP code before creating the branch.`
        );
      }
    }
    if (verificationPolicy.requirePhone && parsedCampusPhone) {
      if (!verifySchoolPhoneProof(body.phoneVerificationToken, ctx.userId, parsedCampusPhone.e164, jwtSecret)) {
        throw new ApiError(
          400,
          'CAMPUS_PHONE_NOT_VERIFIED',
          `Verify the branch phone number "${parsedCampusPhone.display}" with an OTP code before creating the branch.`
        );
      }
    }
    const campusEmailVerifiedAt =
      campusEmailNorm &&
      verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, campusEmailNorm, jwtSecret)
        ? new Date().toISOString()
        : null;
    const campusPhoneVerifiedAt =
      parsedCampusPhone &&
      verifySchoolPhoneProof(body.phoneVerificationToken, ctx.userId, parsedCampusPhone.e164, jwtSecret)
        ? new Date().toISOString()
        : null;
    const campus = this.db.transaction(() =>
      this.organizations.createCampus({
        organizationId,
        schoolId,
        name: body.name,
        code: body.code,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        email: body.email,
        phoneNumber: body.phoneNumber,
        emailVerifiedAt: campusEmailVerifiedAt,
        phoneVerifiedAt: campusPhoneVerifiedAt,
        poAddress: body.poAddress,
        documents: body.documents,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Get('schools/:schoolId/campuses')
  listCampuses(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      const hasSchoolWide = Boolean(
        ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION' || (ctx.scope === 'SCHOOL' && ctx.schoolId === schoolId)
      );
      const allowedCampusIds = hasSchoolWide ? null : ctx.campusId ? [ctx.campusId] : [];
      const campuses = this.organizations.listCampusesBySchool(organizationId, schoolId, allowedCampusIds);
      return { campuses };
    }
    const userContexts = this.memberships
      .getAuthorizedContextsForUser(ctx.userId)
      .filter((c) => c.organizationId === organizationId);
    const hasSchoolWide = userContexts.some(
      (c) => c.scope === 'ORGANIZATION' || (c.scope === 'SCHOOL' && c.schoolId === schoolId)
    );
    const allowedCampusIds = hasSchoolWide
      ? null
      : userContexts
          .filter((c) => c.schoolId === schoolId && c.campusId)
          .map((c) => c.campusId!);

    const campuses = this.organizations.listCampusesBySchool(organizationId, schoolId, allowedCampusIds);
    return { campuses };
  }

  @Patch('campuses/:campusId')
  updateCampus(
    @Param('campusId') campusId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.update')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId && (c.scope === 'ORGANIZATION' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.update'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    }
    const body = updateCampusSchema.parse(rawBody);
    const existingCampus = this.organizations.getCampusById(campusId);
    if (!existingCampus || existingCampus.organizationId !== organizationId || existingCampus.schoolId !== schoolId) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in authorized scope.');
    }
    const jwtSecret = this.config.get().jwtAccessSecret;
    const targetCampusEmail =
      body.email !== undefined
        ? (body.email ?? '').trim().toLowerCase()
        : (existingCampus.email ?? '').trim().toLowerCase();
    const campusEmailVerifiedAt =
      body.emailVerificationToken &&
      targetCampusEmail &&
      verifySchoolEmailProof(body.emailVerificationToken, ctx.userId, targetCampusEmail, jwtSecret)
        ? new Date().toISOString()
        : undefined;
    const rawCampusPhone =
      body.phoneNumber !== undefined
        ? (body.phoneNumber ?? '').trim()
        : (existingCampus.phoneNumber ?? '').trim();
    const parsedTargetCampusPhone = rawCampusPhone
      ? assertValidMpesaPhone(rawCampusPhone, 'Branch phone number')
      : null;
    const campusPhoneVerifiedAt =
      body.phoneVerificationToken &&
      parsedTargetCampusPhone &&
      verifySchoolPhoneProof(
        body.phoneVerificationToken,
        ctx.userId,
        parsedTargetCampusPhone.e164,
        jwtSecret
      )
        ? new Date().toISOString()
        : undefined;
    const campus = this.db.transaction(() =>
      this.organizations.updateCampus({
        organizationId,
        schoolId,
        campusId,
        name: body.name,
        logoUrl: body.logoUrl,
        motto: body.motto,
        vision: body.vision,
        mission: body.mission,
        county: body.county,
        subCounty: body.subCounty,
        location: body.location,
        latitude: body.latitude,
        longitude: body.longitude,
        nearestLandmark: body.nearestLandmark,
        email: body.email,
        phoneNumber: body.phoneNumber,
        emailVerifiedAt: campusEmailVerifiedAt,
        phoneVerifiedAt: campusPhoneVerifiedAt,
        poAddress: body.poAddress,
        status: body.status,
        reason: body.reason,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Post('campuses/:campusId/deactivate')
  @HttpCode(200)
  deactivateCampus(
    @Param('campusId') campusId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.deactivate')) {
        throw new ApiError(
          403,
          'FORBIDDEN_PERMISSION',
          'Missing required permission: campus.deactivate'
        );
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId && (c.scope === 'ORGANIZATION' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.deactivate'))) {
        throw new ApiError(
          403,
          'FORBIDDEN_PERMISSION',
          'Missing required permission: campus.deactivate'
        );
      }
    }
    const body = deactivateCampusSchema.parse(rawBody ?? {});
    const campus = this.db.transaction(() =>
      this.organizations.deactivateCampus({
        organizationId,
        schoolId,
        campusId,
        reason: body.reason,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Post('organizations/:id/documents')
  @HttpCode(201)
  addOrganizationDocument(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertOrganizationAccess(ctx, id);
      if (ctx.isDevRoleOverride) {
        if (ctx.scope !== 'ORGANIZATION') {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only organization administrators can upload organization documents.');
        }
      } else {
        const orgCtxs = this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.organizationId === id && c.scope === 'ORGANIZATION');
        if (orgCtxs.length === 0) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only organization administrators can upload organization documents.');
        }
      }
    }
    const document = organizationDocumentSchema.parse(rawBody);
    const organization = this.db.transaction(() =>
      this.organizations.addOrganizationDocument({
        organizationId: id,
        document,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { organization };
  }

  @Delete('organizations/:id/documents/:documentId')
  removeOrganizationDocument(
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      this.authz.assertOrganizationAccess(ctx, id);
      if (ctx.isDevRoleOverride) {
        if (ctx.scope !== 'ORGANIZATION') {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only organization administrators can remove organization documents.');
        }
      } else {
        const orgCtxs = this.memberships
          .getAuthorizedContextsForUser(ctx.userId)
          .filter((c) => c.organizationId === id && c.scope === 'ORGANIZATION');
        if (orgCtxs.length === 0) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only organization administrators can remove organization documents.');
        }
      }
    }
    const organization = this.db.transaction(() =>
      this.organizations.removeOrganizationDocument({
        organizationId: id,
        documentId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { organization };
  }

  @Post('schools/:schoolId/documents')
  @HttpCode(201)
  addSchoolDocument(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'school.update');
    const document = schoolDocumentSchema.parse(rawBody);
    const school = this.db.transaction(() =>
      this.organizations.addSchoolDocument({
        organizationId,
        schoolId,
        document,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { school };
  }

  @Delete('schools/:schoolId/documents/:documentId')
  removeSchoolDocument(
    @Param('schoolId') schoolId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'school.update');
    const school = this.db.transaction(() =>
      this.organizations.removeSchoolDocument({
        organizationId,
        schoolId,
        documentId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { school };
  }

  @Post('campuses/:campusId/documents')
  @HttpCode(201)
  addCampusDocument(
    @Param('campusId') campusId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.update')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId && (c.scope === 'ORGANIZATION' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.update'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    }
    const document = campusDocumentSchema.parse(rawBody);
    const campus = this.db.transaction(() =>
      this.organizations.addCampusDocument({
        organizationId,
        schoolId,
        campusId,
        document,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }

  @Delete('campuses/:campusId/documents/:documentId')
  removeCampusDocument(
    @Param('campusId') campusId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, schoolId } = this.authz.assertCampusAccess(ctx, campusId);
    if (ctx.isPlatformAdmin || ctx.isDevRoleOverride) {
      if (!ctx.permissions.includes('campus.update')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    } else {
      const schoolContexts = this.memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.organizationId === organizationId && (c.scope === 'ORGANIZATION' || c.schoolId === schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.update'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.update');
      }
    }
    const campus = this.db.transaction(() =>
      this.organizations.removeCampusDocument({
        organizationId,
        schoolId,
        campusId,
        documentId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { campus };
  }
}
