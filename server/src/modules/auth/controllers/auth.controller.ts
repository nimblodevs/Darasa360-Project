import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  loginSchema,
  refreshSchema,
  registerSchema,
  resendVerificationSchema,
  twoFactorDisableSchema,
  twoFactorVerifySchema,
  verifyEmailSchema,
} from '../../../../../shared/schemas.ts';
import type { SlidingWindowRateLimiter } from '../../../core/rateLimiter.ts';
import type { AuthService } from '../public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  applyRateLimit,
  getAuthContext,
  getClientIp,
  getHeader,
  type AuthFastifyRequest,
} from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(TOKENS.AUTH) private readonly auth: AuthService,
    @Inject(TOKENS.AUTH_IP_LIMITER) private readonly authIpLimiter: SlidingWindowRateLimiter,
    @Inject(TOKENS.LOGIN_ACCOUNT_LIMITER) private readonly loginAccountLimiter: SlidingWindowRateLimiter
  ) {}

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
    });
  }

  @Post('verify-email')
  @HttpCode(200)
  verifyEmail(
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply
  ) {
    applyRateLimit(this.authIpLimiter, `verify-email:${getClientIp(req)}`, reply);
    const body = verifyEmailSchema.parse(rawBody);
    return this.auth.verifyEmail({
      token: body.token,
      correlationId: req.correlationId,
      ip: getClientIp(req),
      userAgent: getHeader(req, 'user-agent') ?? null,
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
    return this.auth.login({
      ...body,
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

  @Post('2fa/enroll')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  enrollTwoFactor(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.auth.beginTwoFactorEnroll(ctx.userId);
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
      correlationId: req.correlationId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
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
    });
    return { user };
  }
}
