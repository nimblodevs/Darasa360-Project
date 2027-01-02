import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  addCopiesSchema,
  bulkIssueTextbooksSchema,
  createReservationSchema,
  createTitleSchema,
  issueLoanSchema,
  markLostSchema,
  printLabelsSchema,
  scanReturnSchema,
  textbookSheetPdfSchema,
  updateBorrowPolicySchema,
  waiveFineSchema,
} from './library.schema.ts';
import type { LibraryService } from './library.service.ts';

@Controller('v1/library')
@UseGuards(JwtAuthGuard)
export class LibraryController {
  constructor(
    @Inject(TOKENS.LIBRARY) private readonly library: LibraryService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/titles')
  listTitles(
    @Param('schoolId') schoolId: string,
    @Query('search') search: string | undefined,
    @Query('category') category: string | undefined,
    @Query('subject') subject: string | undefined,
    @Query('gradeLevel') gradeLevel: string | undefined,
    @Query('curriculum') curriculum: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.read',
      this.authz,
      this.memberships
    );
    return {
      titles: this.library.listTitles(schoolId, allowedCampusIds, {
        search,
        category,
        subject,
        gradeLevel,
        curriculum,
      }),
    };
  }

  @Post('schools/:schoolId/titles')
  @HttpCode(201)
  createTitle(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.manage',
      this.authz,
      this.memberships
    );
    const body = createTitleSchema.parse(rawBody);
    return this.library.createTitle(
      {
        organizationId,
        schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      body
    );
  }

  @Post('schools/:schoolId/titles/:titleId/copies')
  @HttpCode(201)
  addCopies(
    @Param('schoolId') schoolId: string,
    @Param('titleId') titleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.manage',
      this.authz,
      this.memberships
    );
    const body = addCopiesSchema.parse(rawBody);
    return {
      copies: this.library.addCopies(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        titleId,
        body
      ),
    };
  }

  @Get('schools/:schoolId/copies')
  listCopies(
    @Param('schoolId') schoolId: string,
    @Query('titleId') titleId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('search') search: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.read',
      this.authz,
      this.memberships
    );
    return {
      copies: this.library.listCopies(schoolId, allowedCampusIds, { titleId, status, search }),
    };
  }

  @Post('schools/:schoolId/copies/print-labels.pdf')
  async printLabelsPdf(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    const body = printLabelsSchema.parse(rawBody);
    const pdf = this.library.generateBarcodeLabelsPdf(schoolId, body.copyIds);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="library-barcode-labels.pdf"')
      .send(pdf);
  }

  @Get('schools/:schoolId/loans')
  listLoans(
    @Param('schoolId') schoolId: string,
    @Query('status') status: string | undefined,
    @Query('borrowerId') borrowerId: string | undefined,
    @Query('loanType') loanType: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.read',
      this.authz,
      this.memberships
    );
    return {
      loans: this.library.listLoans(schoolId, allowedCampusIds, { status, borrowerId, loanType }),
    };
  }

  @Post('schools/:schoolId/loans/issue')
  @HttpCode(201)
  issueLoan(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    const body = issueLoanSchema.parse(rawBody);
    return {
      loan: this.library.issueLoan(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/loans/scan-return')
  scanReturn(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    const body = scanReturnSchema.parse(rawBody);
    return this.library.scanReturn(
      {
        organizationId,
        schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      body
    );
  }

  @Post('schools/:schoolId/loans/:loanId/renew')
  renewLoan(
    @Param('schoolId') schoolId: string,
    @Param('loanId') loanId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    return {
      loan: this.library.renewLoan(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        loanId
      ),
    };
  }

  @Post('schools/:schoolId/loans/:loanId/mark-lost')
  markLost(
    @Param('schoolId') schoolId: string,
    @Param('loanId') loanId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.manage',
      this.authz,
      this.memberships
    );
    const body = markLostSchema.parse(rawBody ?? {});
    return {
      loan: this.library.markLost(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        loanId,
        body.notes
      ),
    };
  }

  @Post('schools/:schoolId/loans/:loanId/waive-fine')
  waiveFine(
    @Param('schoolId') schoolId: string,
    @Param('loanId') loanId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.manage',
      this.authz,
      this.memberships
    );
    const body = waiveFineSchema.parse(rawBody);
    return {
      loan: this.library.waiveFine(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        loanId,
        body
      ),
    };
  }

  @Post('schools/:schoolId/textbooks/bulk-issue')
  @HttpCode(201)
  bulkIssueTextbooks(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    const body = bulkIssueTextbooksSchema.parse(rawBody);
    return this.library.bulkIssueTextbooks(
      {
        organizationId,
        schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      body
    );
  }

  @Get('schools/:schoolId/textbooks/class/:classSectionId/summary')
  getClassTextbookSummary(
    @Param('schoolId') schoolId: string,
    @Param('classSectionId') classSectionId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    return this.library.getClassTextbookSummary(schoolId, classSectionId);
  }

  @Post('schools/:schoolId/textbooks/issuance-sheet.pdf')
  async issuanceSheetPdf(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    const body = textbookSheetPdfSchema.parse(rawBody);
    const pdf = this.library.generateIssuanceSheetPdf(schoolId, body.classSectionId, body.titleId);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="textbook-issuance-sheet.pdf"')
      .send(pdf);
  }

  @Get('schools/:schoolId/reservations')
  listReservations(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.read',
      this.authz,
      this.memberships
    );
    return { reservations: this.library.listReservations(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/reservations')
  @HttpCode(201)
  createReservation(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    const body = createReservationSchema.parse(rawBody);
    return {
      reservation: this.library.createReservation(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/reservations/:reservationId/cancel')
  cancelReservation(
    @Param('schoolId') schoolId: string,
    @Param('reservationId') reservationId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.circulate',
      this.authz,
      this.memberships
    );
    return {
      reservation: this.library.cancelReservation(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        reservationId
      ),
    };
  }

  @Get('schools/:schoolId/policies')
  listPolicies(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    return { policies: this.library.listPolicies(schoolId) };
  }

  @Put('schools/:schoolId/policies')
  updatePolicies(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.manage',
      this.authz,
      this.memberships
    );
    const body = updateBorrowPolicySchema.parse(rawBody);
    return {
      policies: this.library.updatePolicies(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body.policies
      ),
    };
  }

  @Get('schools/:schoolId/clearance/student/:studentId')
  studentClearance(
    @Param('schoolId') schoolId: string,
    @Param('studentId') studentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    return { clearance: this.library.getStudentClearanceStatus(schoolId, studentId) };
  }

  @Get('schools/:schoolId/clearance/staff/:staffId')
  staffClearance(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'library.read', this.authz, this.memberships);
    return { clearance: this.library.getStaffClearanceStatus(schoolId, staffId) };
  }

  @Get('schools/:schoolId/me')
  selfSummary(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'library.self.read',
      this.authz,
      this.memberships
    );
    return this.library.getSelfLibrarySummary(schoolId, ctx.userId);
  }
}
