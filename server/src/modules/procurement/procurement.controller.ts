import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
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
  addRfqBidSchema,
  awardRfqSchema,
  createBudgetSchema,
  createGrnSchema,
  createLpoSchema,
  createRequisitionSchema,
  createRfqSchema,
  createVendorSchema,
  matchInvoiceSchema,
  payInvoiceSchema,
  reviewActionSchema,
  updateVendorStatusSchema,
} from './procurement.schema.ts';
import type { ProcurementService } from './procurement.service.ts';

@Controller('v1/procurement')
@UseGuards(JwtAuthGuard)
export class ProcurementController {
  constructor(
    @Inject(TOKENS.PROCUREMENT) private readonly procurement: ProcurementService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/summary')
  summary(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { summary: this.procurement.getSummary(schoolId, allowedCampusIds) };
  }

  // ---- Vendors ----
  @Get('schools/:schoolId/vendors')
  listVendors(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { vendors: this.procurement.listVendors(schoolId) };
  }

  @Post('schools/:schoolId/vendors')
  @HttpCode(201)
  createVendor(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      vendor: this.procurement.createVendor(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createVendorSchema.parse(rawBody)
      ),
    };
  }

  @Patch('schools/:schoolId/vendors/:vendorId/status')
  updateVendorStatus(@Param('schoolId') schoolId: string, @Param('vendorId') vendorId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      vendor: this.procurement.updateVendorStatus(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        vendorId,
        updateVendorStatusSchema.parse(rawBody)
      ),
    };
  }

  // ---- Budgets ----
  @Get('schools/:schoolId/budgets')
  listBudgets(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { budgets: this.procurement.listBudgets(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/budgets')
  @HttpCode(201)
  createBudget(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      budget: this.procurement.createBudget(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createBudgetSchema.parse(rawBody)
      ),
    };
  }

  // ---- Requisitions ----
  @Get('schools/:schoolId/requisitions')
  listRequisitions(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { requisitions: this.procurement.listRequisitions(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/requisitions')
  @HttpCode(201)
  createRequisition(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.request', this.authz, this.memberships);
    return {
      requisition: this.procurement.createRequisition(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createRequisitionSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/requisitions/:requisitionId/submit')
  submitReq(@Param('schoolId') schoolId: string, @Param('requisitionId') requisitionId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.request', this.authz, this.memberships);
    return {
      requisition: this.procurement.transitionRequisition(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        requisitionId,
        'SUBMIT'
      ),
    };
  }

  @Post('schools/:schoolId/requisitions/:requisitionId/approve')
  approveReq(@Param('schoolId') schoolId: string, @Param('requisitionId') requisitionId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      requisition: this.procurement.transitionRequisition(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        requisitionId,
        'APPROVE'
      ),
    };
  }

  @Post('schools/:schoolId/requisitions/:requisitionId/return')
  returnReq(@Param('schoolId') schoolId: string, @Param('requisitionId') requisitionId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    const body = reviewActionSchema.parse(rawBody ?? {});
    return {
      requisition: this.procurement.transitionRequisition(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        requisitionId,
        'RETURN',
        body.reason
      ),
    };
  }

  @Post('schools/:schoolId/requisitions/:requisitionId/reject')
  rejectReq(@Param('schoolId') schoolId: string, @Param('requisitionId') requisitionId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    const body = reviewActionSchema.parse(rawBody ?? {});
    return {
      requisition: this.procurement.transitionRequisition(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        requisitionId,
        'REJECT',
        body.reason
      ),
    };
  }

  // ---- RFQs & Bids ----
  @Get('schools/:schoolId/rfqs')
  listRfqs(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { rfqs: this.procurement.listRfqs(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/rfqs')
  @HttpCode(201)
  createRfq(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      rfq: this.procurement.createRfq(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createRfqSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/rfqs/:rfqId/bids')
  @HttpCode(201)
  addBid(@Param('schoolId') schoolId: string, @Param('rfqId') rfqId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      rfq: this.procurement.addRfqBid(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        rfqId,
        addRfqBidSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/rfqs/:rfqId/award')
  awardRfq(@Param('schoolId') schoolId: string, @Param('rfqId') rfqId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      rfq: this.procurement.awardRfq(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        rfqId,
        awardRfqSchema.parse(rawBody)
      ),
    };
  }

  // ---- LPOs ----
  @Get('schools/:schoolId/lpos')
  listLpos(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { lpos: this.procurement.listLpos(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/lpos')
  @HttpCode(201)
  createLpo(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      lpo: this.procurement.createLpo(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createLpoSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/lpos/:lpoId/submit')
  submitLpo(@Param('schoolId') schoolId: string, @Param('lpoId') lpoId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      lpo: this.procurement.submitLpo(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        lpoId
      ),
    };
  }

  @Post('schools/:schoolId/lpos/:lpoId/return')
  returnLpo(@Param('schoolId') schoolId: string, @Param('lpoId') lpoId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    const body = reviewActionSchema.parse(rawBody ?? {});
    return {
      lpo: this.procurement.returnLpo(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        lpoId,
        body.reason
      ),
    };
  }

  @Post('schools/:schoolId/lpos/:lpoId/approve')
  approveLpo(@Param('schoolId') schoolId: string, @Param('lpoId') lpoId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      lpo: this.procurement.approveLpo(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        lpoId
      ),
    };
  }

  @Post('schools/:schoolId/lpos/:lpoId/issue')
  issueLpo(@Param('schoolId') schoolId: string, @Param('lpoId') lpoId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.manage', this.authz, this.memberships);
    return {
      lpo: this.procurement.issueLpoToVendor(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        lpoId
      ),
    };
  }

  @Get('schools/:schoolId/lpos/:lpoId/document.pdf')
  async lpoPdf(@Param('schoolId') schoolId: string, @Param('lpoId') lpoId: string, @Req() req: AuthFastifyRequest, @Res() reply: FastifyReply) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    const pdf = this.procurement.getLpoPdf(schoolId, lpoId);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${pdf.filename}"`)
      .send(pdf.buffer);
  }

  // ---- GRNs ----
  @Get('schools/:schoolId/grns')
  listGrns(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { grns: this.procurement.listGrns(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/grns')
  @HttpCode(201)
  createGrn(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.receive', this.authz, this.memberships);
    return {
      grn: this.procurement.createGrn(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createGrnSchema.parse(rawBody)
      ),
    };
  }

  // ---- Invoices & Payments ----
  @Get('schools/:schoolId/invoices')
  listInvoices(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.read', this.authz, this.memberships);
    return { invoices: this.procurement.listInvoices(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/invoices/match')
  @HttpCode(201)
  matchInvoice(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      invoice: this.procurement.matchInvoice(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        matchInvoiceSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/invoices/:invoiceId/schedule-payment')
  payInvoice(@Param('schoolId') schoolId: string, @Param('invoiceId') invoiceId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'procurement.approve', this.authz, this.memberships);
    return {
      invoice: this.procurement.payInvoice(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        invoiceId,
        payInvoiceSchema.parse(rawBody)
      ),
    };
  }
}
