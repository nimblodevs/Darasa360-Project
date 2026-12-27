import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resendVerificationSchema,
  twoFactorChallengeSchema,
  twoFactorDisableSchema,
  twoFactorLoginResendSchema,
  twoFactorVerifySchema,
  verifyEmailSchema,
} from '../../../../../shared/schemas.ts';
import { ApiError } from '../../../core/errors.ts';
import type { SlidingWindowRateLimiter } from '../../../core/rateLimiter.ts';
import type { AuthService } from '../public.ts';
import type { MailService } from '../../mail/public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  applyRateLimit,
  getAuthContext,
  getClientIp,
  getHeader,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(TOKENS.AUTH) private readonly auth: AuthService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService,
    @Inject(TOKENS.AUTH_IP_LIMITER) private readonly authIpLimiter: SlidingWindowRateLimiter,
    @Inject(TOKENS.LOGIN_ACCOUNT_LIMITER) private readonly loginAccountLimiter: SlidingWindowRateLimiter
  ) {}

  @Get('email-status')
  emailStatus() {
    return { emailDeliveryConfigured: this.mail.isConfigured() };
  }

  @Post('register')
  @HttpCode(201)
  register(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `reg:${getClientIp(req)}`, reply);
    const body = registerSchema.parse(rawBody);
    return this.auth.register({
      ...body,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
      baseUrl: getRequestBaseUrl(req),
    });
  }

  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `verify-email-ip:${getClientIp(req)}`, reply);
    const body = verifyEmailSchema.parse(rawBody);
    applyRateLimit(this.loginAccountLimiter, `verify-email-acct:${body.email}`, reply);
    return this.auth.verifyEmail({
      email: body.email,
      token: body.token,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
      baseUrl: getRequestBaseUrl(req),
    });
  }

  @Post('resend-verification')
  @HttpCode(200)
  resendVerification(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `resend-ip:${getClientIp(req)}`, reply);
    const body = resendVerificationSchema.parse(rawBody);
    applyRateLimit(this.loginAccountLimiter, `resend-acct:${body.email}`, reply);
    return this.auth.resendVerification({
      email: body.email,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
      baseUrl: getRequestBaseUrl(req),
    });
  }

  @Post('login')
  @HttpCode(200)
  login(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `login-ip:${getClientIp(req)}`, reply);
    const body = loginSchema.parse(rawBody);
    applyRateLimit(this.loginAccountLimiter, `login-acct:${body.email}`, reply);
    try {
      return this.auth.login({
        ...body,
        correlationId: req.correlationId,
        ip: getClientIp(req),
        userAgent: getHeader(req, 'user-agent') ?? null,
        baseUrl: getRequestBaseUrl(req),
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TWO_FACTOR_REQUIRED' && !body.twoFactorCode) {
        return this.auth.startTwoFactorChallenge({
          email: body.email,
          password: body.password,
          correlationId: req.correlationId,
          ip: getClientIp(req),
          userAgent: getHeader(req, 'user-agent') ?? null,
        });
      }
      throw err;
    }
  }

  @Post('login/2fa')
  @HttpCode(200)
  completeTwoFactorLogin(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `login-2fa-ip:${getClientIp(req)}`, reply);
    const body = twoFactorChallengeSchema.parse(rawBody);
    const { userId } = this.auth.verifyTwoFactorChallengeTokenOnly(body.challengeToken);
    applyRateLimit(this.loginAccountLimiter, `login-2fa-acct:${userId}`, reply);
    return this.auth.completeTwoFactorChallenge({
      challengeToken: body.challengeToken,
      code: body.code,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
      baseUrl: getRequestBaseUrl(req),
    });
  }

  @Post('login/2fa/send-otp')
  @HttpCode(200)
  sendTwoFactorLoginOtp(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `login-2fa-otp-ip:${getClientIp(req)}`, reply);
    const body = twoFactorLoginResendSchema.parse(rawBody);
    const { userId } = this.auth.verifyTwoFactorChallengeTokenOnly(body.challengeToken);
    applyRateLimit(this.loginAccountLimiter, `login-2fa-otp-acct:${userId}`, reply);
    return this.auth.sendLoginTwoFactorEmailOtp({
      challengeToken: body.challengeToken,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
    });
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `refresh:${getClientIp(req)}`, reply);
    const body = refreshSchema.parse(rawBody);
    return this.auth.refresh({
      refreshToken: body.refreshToken,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
    });
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  logout(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.auth.logout({
      sessionId: ctx.sessionId,
      userId: ctx.userId,
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  changePassword(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    applyRateLimit(this.authIpLimiter, `change-pw-ip:${getClientIp(req)}`, reply);
    applyRateLimit(this.loginAccountLimiter, `change-pw-acct:${ctx.userId}`, reply);
    const body = changePasswordSchema.parse(rawBody);
    return this.auth.changePassword({
      userId: ctx.userId,
      sessionId: ctx.sessionId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('2fa/enroll')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  enrollTwoFactor(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.auth.beginTwoFactorEnroll(ctx.userId);
  }

  @Post('2fa/enroll/email-otp')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  enrollTwoFactorEmailOtp(
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    applyRateLimit(this.authIpLimiter, `2fa-email-otp-ip:${getClientIp(req)}`, reply);
    applyRateLimit(this.loginAccountLimiter, `2fa-email-otp-acct:${ctx.userId}`, reply);
    return this.auth.beginTwoFactorEmailOtpEnroll({
      userId: ctx.userId,
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('2fa/verify')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  verifyTwoFactor(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = twoFactorVerifySchema.parse(rawBody);
    return this.auth.confirmTwoFactorEnroll({
      userId: ctx.userId,
      code: body.code,
      method: body.method,
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      baseUrl: getRequestBaseUrl(req),
    });
  }

  @Post('2fa/disable')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  disableTwoFactor(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = twoFactorDisableSchema.parse(rawBody);
    const user = this.auth.disableTwoFactor({
      userId: ctx.userId,
      password: body.password,
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
      baseUrl: getRequestBaseUrl(req),
    });
    return { user };
  }
}
