import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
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
  assignAssetSchema,
  createAssetSchema,
  createItemSchema,
  createStocktakeSchema,
  createStoreSchema,
  dispatchTransferSchema,
  issueStockSchema,
  returnAssetSchema,
  submitStocktakeCountsSchema,
  writeOffStockSchema,
} from './inventory.schema.ts';
import type { InventoryService } from './inventory.service.ts';

@Controller('v1/inventory')
@UseGuards(JwtAuthGuard)
export class InventoryController {
  constructor(
    @Inject(TOKENS.INVENTORY) private readonly inventory: InventoryService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/stores')
  listStores(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { stores: this.inventory.listStores(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/stores')
  @HttpCode(201)
  createStore(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.manage', this.authz, this.memberships);
    return {
      store: this.inventory.createStore(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createStoreSchema.parse(rawBody)
      ),
    };
  }

  @Get('schools/:schoolId/items')
  listItems(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { items: this.inventory.listItems(schoolId) };
  }

  @Post('schools/:schoolId/items')
  @HttpCode(201)
  createItem(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.manage', this.authz, this.memberships);
    return {
      item: this.inventory.createItem(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createItemSchema.parse(rawBody)
      ),
    };
  }

  @Get('schools/:schoolId/balances')
  listBalances(
    @Param('schoolId') schoolId: string,
    @Query('storeId') storeId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { balances: this.inventory.listBalances(schoolId, allowedCampusIds, storeId || undefined) };
  }

  @Get('schools/:schoolId/alerts/low-stock')
  lowStock(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { alerts: this.inventory.getLowStockAlerts(schoolId, allowedCampusIds) };
  }

  @Get('schools/:schoolId/alerts/expiring-batches')
  expiringBatches(@Param('schoolId') schoolId: string, @Query('days') days: string | undefined, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { batches: this.inventory.getExpiringBatches(schoolId, allowedCampusIds, Number(days) || 30) };
  }

  @Get('schools/:schoolId/assets')
  listAssets(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { assets: this.inventory.listAssets(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/assets')
  @HttpCode(201)
  createAsset(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.manage', this.authz, this.memberships);
    return {
      asset: this.inventory.createAsset(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createAssetSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/assets/:assetId/assign')
  assignAsset(@Param('schoolId') schoolId: string, @Param('assetId') assetId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.issue', this.authz, this.memberships);
    return {
      asset: this.inventory.assignAsset(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        assetId,
        assignAssetSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/assets/:assetId/return')
  returnAsset(@Param('schoolId') schoolId: string, @Param('assetId') assetId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.issue', this.authz, this.memberships);
    return {
      asset: this.inventory.returnAsset(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        assetId,
        returnAssetSchema.parse(rawBody ?? {})
      ),
    };
  }

  @Get('schools/:schoolId/assets/clearance/staff/:staffId')
  staffClearance(@Param('schoolId') schoolId: string, @Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { clearance: this.inventory.getStaffAssetClearance(schoolId, staffId) };
  }

  @Get('schools/:schoolId/assets/tags.pdf')
  async assetTagsPdf(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest, @Res() reply: FastifyReply) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="asset-tags.pdf"')
      .send(this.inventory.buildAssetTagsPdf(schoolId));
  }

  @Get('schools/:schoolId/ledger')
  ledger(@Param('schoolId') schoolId: string, @Query('itemId') itemId: string | undefined, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { movements: this.inventory.getItemLedger(schoolId, itemId || undefined) };
  }

  @Post('schools/:schoolId/movements/issue')
  @HttpCode(201)
  issueStock(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.issue', this.authz, this.memberships);
    return {
      movement: this.inventory.issueStock(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        issueStockSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/movements/write-off')
  @HttpCode(201)
  writeOffStock(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.approve', this.authz, this.memberships);
    return {
      movement: this.inventory.writeOffStock(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        writeOffStockSchema.parse(rawBody)
      ),
    };
  }

  @Get('schools/:schoolId/transfers')
  listTransfers(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { transfers: this.inventory.listTransfers(schoolId) };
  }

  @Post('schools/:schoolId/transfers/dispatch')
  @HttpCode(201)
  dispatchTransfer(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.manage', this.authz, this.memberships);
    return {
      transfer: this.inventory.dispatchTransfer(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        dispatchTransferSchema.parse(rawBody)
      ),
    };
  }

  @Post('schools/:schoolId/transfers/:transferId/receive')
  receiveTransfer(@Param('schoolId') schoolId: string, @Param('transferId') transferId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.issue', this.authz, this.memberships);
    return {
      transfer: this.inventory.receiveTransfer(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        transferId
      ),
    };
  }

  @Get('schools/:schoolId/stocktakes')
  listStocktakes(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return { stocktakes: this.inventory.listStocktakes(schoolId) };
  }

  @Post('schools/:schoolId/stocktakes')
  @HttpCode(201)
  createStocktake(@Param('schoolId') schoolId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.manage', this.authz, this.memberships);
    return {
      stocktake: this.inventory.createStocktake(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        createStocktakeSchema.parse(rawBody)
      ),
    };
  }

  @Get('schools/:schoolId/stocktakes/:stocktakeId/blind-sheet.pdf')
  async blindSheetPdf(@Param('schoolId') schoolId: string, @Param('stocktakeId') stocktakeId: string, @Req() req: AuthFastifyRequest, @Res() reply: FastifyReply) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.read', this.authz, this.memberships);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', 'attachment; filename="blind-stocktake-sheet.pdf"')
      .send(this.inventory.getBlindSheetPdf(schoolId, stocktakeId));
  }

  @Post('schools/:schoolId/stocktakes/:stocktakeId/submit-counts')
  submitCounts(@Param('schoolId') schoolId: string, @Param('stocktakeId') stocktakeId: string, @Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.issue', this.authz, this.memberships);
    const body = submitStocktakeCountsSchema.parse(rawBody);
    return {
      stocktake: this.inventory.submitStocktakeCounts(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        stocktakeId,
        body.counts
      ),
    };
  }

  @Post('schools/:schoolId/stocktakes/:stocktakeId/approve')
  approveStocktake(@Param('schoolId') schoolId: string, @Param('stocktakeId') stocktakeId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(ctx, schoolId, 'inventory.approve', this.authz, this.memberships);
    return {
      stocktake: this.inventory.approveStocktake(
        { organizationId, schoolId, allowedCampusIds, actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
        stocktakeId
      ),
    };
  }
}
