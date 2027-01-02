import { Controller, Get, Inject, Param, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { TOKENS } from '../../common/constants/tokens.ts';
import { ApiError } from '../../core/errors.ts';
import type { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import type { ProcurementService } from './procurement.service.ts';

@Controller('v1/public')
export class ProcurementPublicController {
  constructor(
    @Inject(TOKENS.PROCUREMENT) private readonly procurement: ProcurementService,
    @Inject(TOKENS.PROCUREMENT_VERIFY_LIMITER) private readonly limiter: SlidingWindowRateLimiter
  ) {}

  @Get('verify-lpo/:verificationHash')
  verifyLpo(@Param('verificationHash') verificationHash: string, @Req() req: FastifyRequest) {
    const key = req.ip ?? 'unknown';
    const check = this.limiter.check(key);
    if (!check.allowed) {
      throw new ApiError(429, 'RATE_LIMITED', 'Too many verification attempts. Please try again shortly.');
    }
    return this.procurement.getLpoByVerificationHash(verificationHash);
  }
}
