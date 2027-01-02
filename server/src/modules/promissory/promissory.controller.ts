import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TOKENS } from '../../common/constants/tokens.ts';
import { ApiError } from '../../common/errors/app-error.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  createPromissoryNoteSchema,
  recordPromissoryPaymentSchema,
  updatePromissoryStatusSchema,
} from './promissory.schema.ts';
import { PromissoryService } from './promissory.service.ts';
import type { PromissoryStatus } from './promissory.types.ts';

@Controller('v1/finance/promissory-notes')
@UseGuards(JwtAuthGuard)
export class PromissoryController {
  constructor(
    @Inject(PromissoryService) private readonly service: PromissoryService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId')
  public list(
    @Param('schoolId') schoolId: string,
    @Query('status') status: string | undefined,
    @Query('studentId') studentId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'finance.read', this.authz, this.memberships);
    const validStatuses: PromissoryStatus[] = ['PENDING', 'HONOURED', 'OVERDUE', 'CANCELLED'];
    const parsedStatus =
      status && validStatuses.includes(status as PromissoryStatus)
        ? (status as PromissoryStatus)
        : undefined;
    return this.service.listNotes(schoolId, { status: parsedStatus, studentId });
  }

  @Post('schools/:schoolId')
  @HttpCode(201)
  public createForSchool(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'finance.manage', this.authz, this.memberships);
    const parsed = createPromissoryNoteSchema.parse(rawBody);
    return { note: this.service.createNote(schoolId, ctx.userId, parsed) };
  }

  @Post()
  @HttpCode(201)
  public create(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = createPromissoryNoteSchema.parse(rawBody);
    if (!parsed.schoolId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'schoolId is required.');
    }
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, parsed.schoolId, 'finance.manage', this.authz, this.memberships);
    return { note: this.service.createNote(parsed.schoolId, ctx.userId, parsed) };
  }

  @Post('schools/:schoolId/:noteId/payments')
  public recordPayment(
    @Param('schoolId') schoolId: string,
    @Param('noteId') noteId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'finance.manage', this.authz, this.memberships);
    const parsed = recordPromissoryPaymentSchema.parse(rawBody);
    return { note: this.service.recordPayment(schoolId, noteId, ctx.userId, parsed) };
  }

  @Patch('schools/:schoolId/:noteId/status')
  public updateStatus(
    @Param('schoolId') schoolId: string,
    @Param('noteId') noteId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'finance.manage', this.authz, this.memberships);
    const parsed = updatePromissoryStatusSchema.parse(rawBody);
    return { note: this.service.updateStatus(schoolId, noteId, parsed) };
  }
}
