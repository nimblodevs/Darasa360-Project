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
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  createRouteSchema,
  createSubscriptionSchema,
  createVehicleSchema,
  logGateMovementSchema,
  recordBoardingSchema,
  routeStopInputSchema,
  startTripSchema,
  updateSubscriptionStatusSchema,
  updateVehicleSchema,
} from './transport.schema.ts';
import type { TransportService } from './transport.service.ts';
import type { TransportSubscriptionStatus } from './transport.types.ts';

@Controller('v1/transport')
@UseGuards(JwtAuthGuard)
export class TransportController {
  constructor(
    @Inject(TOKENS.TRANSPORT) private readonly transport: TransportService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/vehicles')
  listVehicles(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    return { vehicles: this.transport.listVehicles(schoolId, allowedCampusIds) };
  }

  @Get('schools/:schoolId/compliance/expiring')
  getComplianceAlerts(
    @Param('schoolId') schoolId: string,
    @Query('days') days: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    const windowDays = days ? Math.max(1, Math.min(180, Number(days) || 30)) : 30;
    return { alerts: this.transport.getComplianceAlerts(schoolId, allowedCampusIds, windowDays) };
  }

  @Post('schools/:schoolId/vehicles')
  @HttpCode(201)
  createVehicle(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const body = createVehicleSchema.parse(rawBody);
    return {
      vehicle: this.transport.createVehicle(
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

  @Patch('schools/:schoolId/vehicles/:vehicleId')
  updateVehicle(
    @Param('schoolId') schoolId: string,
    @Param('vehicleId') vehicleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const patch = updateVehicleSchema.parse(rawBody);
    return {
      vehicle: this.transport.updateVehicle(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        vehicleId,
        patch
      ),
    };
  }

  @Get('schools/:schoolId/routes')
  listRoutes(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    return { routes: this.transport.listRoutes(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/routes')
  @HttpCode(201)
  createRoute(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const body = createRouteSchema.parse(rawBody);
    return {
      route: this.transport.createRoute(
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

  @Post('schools/:schoolId/routes/:routeId/stops')
  @HttpCode(201)
  addStop(
    @Param('schoolId') schoolId: string,
    @Param('routeId') routeId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const body = routeStopInputSchema.parse(rawBody);
    return {
      stop: this.transport.addRouteStop(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        routeId,
        body
      ),
    };
  }

  @Get('schools/:schoolId/subscriptions')
  listSubscriptions(
    @Param('schoolId') schoolId: string,
    @Query('routeId') routeId: string | undefined,
    @Query('studentId') studentId: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    const valid = new Set<TransportSubscriptionStatus>(['ACTIVE', 'PAUSED', 'CANCELLED']);
    return {
      subscriptions: this.transport.listSubscriptions(schoolId, allowedCampusIds, {
        routeId: routeId || undefined,
        studentId: studentId || undefined,
        status: status && valid.has(status as TransportSubscriptionStatus) ? (status as TransportSubscriptionStatus) : undefined,
      }),
    };
  }

  @Post('schools/:schoolId/subscriptions')
  @HttpCode(201)
  createSubscription(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const body = createSubscriptionSchema.parse(rawBody);
    return {
      subscription: this.transport.createSubscription(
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

  @Patch('schools/:schoolId/subscriptions/:subscriptionId/status')
  updateSubscriptionStatus(
    @Param('schoolId') schoolId: string,
    @Param('subscriptionId') subscriptionId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.manage',
      this.authz,
      this.memberships
    );
    const body = updateSubscriptionStatusSchema.parse(rawBody);
    return {
      subscription: this.transport.updateSubscriptionStatus(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        subscriptionId,
        body.status
      ),
    };
  }

  @Get('schools/:schoolId/trips')
  listTrips(
    @Param('schoolId') schoolId: string,
    @Query('tripDate') tripDate: string | undefined,
    @Query('routeId') routeId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    return {
      trips: this.transport.listTrips(schoolId, allowedCampusIds, {
        tripDate: tripDate || undefined,
        routeId: routeId || undefined,
      }),
    };
  }

  @Post('schools/:schoolId/trips/start')
  @HttpCode(201)
  startTrip(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.trip.operate',
      this.authz,
      this.memberships
    );
    const body = startTripSchema.parse(rawBody);
    return this.transport.startTrip(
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

  @Get('schools/:schoolId/trips/:tripId/manifest')
  getManifest(
    @Param('schoolId') schoolId: string,
    @Param('tripId') tripId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.read',
      this.authz,
      this.memberships
    );
    return this.transport.getTripManifest(schoolId, allowedCampusIds, tripId);
  }

  @Post('schools/:schoolId/trips/:tripId/gate-log')
  logGateMovement(
    @Param('schoolId') schoolId: string,
    @Param('tripId') tripId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.trip.operate',
      this.authz,
      this.memberships
    );
    const body = logGateMovementSchema.parse(rawBody);
    return {
      trip: this.transport.logGateMovement(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tripId,
        body
      ),
    };
  }

  @Post('schools/:schoolId/trips/:tripId/boarding')
  recordBoarding(
    @Param('schoolId') schoolId: string,
    @Param('tripId') tripId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'transport.trip.operate',
      this.authz,
      this.memberships
    );
    const body = recordBoardingSchema.parse(rawBody);
    return {
      boarding: this.transport.recordBoarding(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tripId,
        body
      ),
    };
  }

  @Get('schools/:schoolId/me')
  getMyTransport(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.transport.getParentTransportOverview(schoolId, ctx.userId);
  }
}
