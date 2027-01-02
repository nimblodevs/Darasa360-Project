import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { TransportRepository } from './transport.repository.ts';
import type {
  StudentTransportSubscriptionRecord,
  TransportBoardingLogRecord,
  TransportBoardingStatus,
  TransportComplianceAlertItem,
  TransportRouteDirection,
  TransportRouteRecord,
  TransportRouteStopRecord,
  TransportRouteWithStops,
  TransportSubscriptionStatus,
  TransportSubscriptionType,
  TransportTripDirection,
  TransportTripRecord,
  TransportVehicleRecord,
  TransportVehicleStatus,
} from './transport.types.ts';

export interface TransportActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

function daysUntil(isoDate: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [y, m, d] = isoDate.split('-').map(Number);
  const targetUtc = Date.UTC(y, (m || 1) - 1, d || 1);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export class TransportService {
  constructor(
    private readonly repo: TransportRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private resolveStaffName(staffId: string | null | undefined): string | null {
    if (!staffId) return null;
    const s = this.repo.getDb().tables.staffProfiles.find((x) => x.id === staffId);
    return s ? s.fullName : null;
  }

  private resolveDefaultCampusId(schoolId: string, provided?: string): string {
    if (provided) return provided;
    const campus = this.repo
      .getDb()
      .tables.campuses.find((c) => c.schoolId === schoolId && c.deletedAt === null);
    if (!campus) throw new ApiError(400, 'CAMPUS_REQUIRED', 'A valid campus is required.');
    return campus.id;
  }

  private assertCampus(allowedCampusIds: string[] | null, campusId: string): void {
    if (allowedCampusIds !== null && !allowedCampusIds.includes(campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus.');
    }
  }

  // ---- Vehicles & Compliance ----
  public listVehicles(schoolId: string, allowedCampusIds: string[] | null): TransportVehicleRecord[] {
    return this.repo.store.vehicles
      .filter((v) => v.schoolId === schoolId && (allowedCampusIds === null || allowedCampusIds.includes(v.campusId)))
      .sort((a, b) => a.registrationNumber.localeCompare(b.registrationNumber));
  }

  public getComplianceAlerts(
    schoolId: string,
    allowedCampusIds: string[] | null,
    windowDays = 30
  ): TransportComplianceAlertItem[] {
    const vehicles = this.listVehicles(schoolId, allowedCampusIds).filter((v) => v.status !== 'RETIRED');
    const alerts: TransportComplianceAlertItem[] = [];
    const checks: Array<{
      key: keyof Pick<
        TransportVehicleRecord,
        'psvInsuranceExpiry' | 'ntsaInspectionExpiry' | 'speedGovernorCertExpiry' | 'tlbLicenseExpiry'
      >;
      type: TransportComplianceAlertItem['certificateType'];
      label: string;
    }> = [
      { key: 'psvInsuranceExpiry', type: 'PSV_INSURANCE', label: 'PSV Insurance' },
      { key: 'ntsaInspectionExpiry', type: 'NTSA_INSPECTION', label: 'NTSA Inspection' },
      { key: 'speedGovernorCertExpiry', type: 'SPEED_GOVERNOR', label: 'Speed Governor Certificate' },
      { key: 'tlbLicenseExpiry', type: 'TLB_LICENSE', label: 'TLB License' },
    ];

    for (const v of vehicles) {
      for (const chk of checks) {
        const exp = v[chk.key];
        if (!exp) continue;
        const remaining = daysUntil(exp);
        if (remaining <= windowDays) {
          alerts.push({
            vehicleId: v.id,
            registrationNumber: v.registrationNumber,
            campusId: v.campusId,
            certificateType: chk.type,
            label: chk.label,
            expiryDate: exp,
            daysRemaining: remaining,
            severity: remaining < 0 ? 'EXPIRED' : 'EXPIRING_SOON',
          });
        }
      }
    }
    return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
  }

  public createVehicle(
    actor: TransportActorMeta,
    input: {
      campusId?: string;
      registrationNumber: string;
      makeModel?: string | null;
      capacity: number;
      driverStaffId?: string | null;
      minderStaffId?: string | null;
      psvInsuranceExpiry?: string | null;
      ntsaInspectionExpiry?: string | null;
      speedGovernorCertExpiry?: string | null;
      tlbLicenseExpiry?: string | null;
      status?: TransportVehicleStatus;
      notes?: string | null;
    }
  ): TransportVehicleRecord {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const dup = this.repo.store.vehicles.find(
      (v) => v.schoolId === actor.schoolId && v.registrationNumber === input.registrationNumber
    );
    if (dup) {
      throw new ApiError(409, 'VEHICLE_EXISTS', `Vehicle ${input.registrationNumber} is already registered.`);
    }
    const now = new Date().toISOString();
    const record: TransportVehicleRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      registrationNumber: input.registrationNumber,
      makeModel: input.makeModel?.trim() || null,
      capacity: input.capacity,
      driverStaffId: input.driverStaffId ?? null,
      driverName: this.resolveStaffName(input.driverStaffId),
      minderStaffId: input.minderStaffId ?? null,
      minderName: this.resolveStaffName(input.minderStaffId),
      psvInsuranceExpiry: input.psvInsuranceExpiry ?? null,
      ntsaInspectionExpiry: input.ntsaInspectionExpiry ?? null,
      speedGovernorCertExpiry: input.speedGovernorCertExpiry ?? null,
      tlbLicenseExpiry: input.tlbLicenseExpiry ?? null,
      status: input.status ?? 'ACTIVE',
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.vehicles.push(record);
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      actorUserId: actor.actorUserId,
      action: 'transport.vehicle.created',
      entityType: 'transport_vehicle',
      entityId: record.id,
      metadata: { registrationNumber: record.registrationNumber, capacity: record.capacity },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return record;
  }

  public updateVehicle(
    actor: TransportActorMeta,
    vehicleId: string,
    patch: Partial<{
      registrationNumber: string;
      makeModel: string | null;
      capacity: number;
      driverStaffId: string | null;
      minderStaffId: string | null;
      psvInsuranceExpiry: string | null;
      ntsaInspectionExpiry: string | null;
      speedGovernorCertExpiry: string | null;
      tlbLicenseExpiry: string | null;
      status: TransportVehicleStatus;
      notes: string | null;
    }>
  ): TransportVehicleRecord {
    const idx = this.repo.store.vehicles.findIndex(
      (v) => v.schoolId === actor.schoolId && v.id === vehicleId
    );
    if (idx === -1) throw new ApiError(404, 'VEHICLE_NOT_FOUND', 'Vehicle not found.');
    const existing = this.repo.store.vehicles[idx];
    this.assertCampus(actor.allowedCampusIds, existing.campusId);

    const driverStaffId = patch.driverStaffId !== undefined ? patch.driverStaffId : existing.driverStaffId;
    const minderStaffId = patch.minderStaffId !== undefined ? patch.minderStaffId : existing.minderStaffId;
    const updated: TransportVehicleRecord = {
      ...existing,
      registrationNumber: patch.registrationNumber ?? existing.registrationNumber,
      makeModel: patch.makeModel !== undefined ? patch.makeModel?.trim() || null : existing.makeModel,
      capacity: patch.capacity ?? existing.capacity,
      driverStaffId,
      driverName: this.resolveStaffName(driverStaffId),
      minderStaffId,
      minderName: this.resolveStaffName(minderStaffId),
      psvInsuranceExpiry:
        patch.psvInsuranceExpiry !== undefined ? patch.psvInsuranceExpiry : existing.psvInsuranceExpiry,
      ntsaInspectionExpiry:
        patch.ntsaInspectionExpiry !== undefined ? patch.ntsaInspectionExpiry : existing.ntsaInspectionExpiry,
      speedGovernorCertExpiry:
        patch.speedGovernorCertExpiry !== undefined
          ? patch.speedGovernorCertExpiry
          : existing.speedGovernorCertExpiry,
      tlbLicenseExpiry:
        patch.tlbLicenseExpiry !== undefined ? patch.tlbLicenseExpiry : existing.tlbLicenseExpiry,
      status: patch.status ?? existing.status,
      notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
      updatedAt: new Date().toISOString(),
    };
    this.repo.store.vehicles[idx] = updated;
    this.repo.persist();
    return updated;
  }

  // ---- Routes & Stops ----
  public listRoutes(schoolId: string, allowedCampusIds: string[] | null): TransportRouteWithStops[] {
    const store = this.repo.store;
    return store.routes
      .filter((r) => r.schoolId === schoolId && (allowedCampusIds === null || allowedCampusIds.includes(r.campusId)))
      .map((r) => {
        const vehicle = r.vehicleId ? store.vehicles.find((v) => v.id === r.vehicleId) : null;
        const stops = store.stops
          .filter((s) => s.routeId === r.id)
          .sort((a, b) => a.stopOrder - b.stopOrder);
        const activeSubscribersCount = store.subscriptions.filter(
          (sub) => sub.routeId === r.id && sub.status === 'ACTIVE'
        ).length;
        return {
          ...r,
          stops,
          vehicleRegistration: vehicle?.registrationNumber ?? null,
          driverName: vehicle?.driverName ?? null,
          minderName: vehicle?.minderName ?? null,
          activeSubscribersCount,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public createRoute(
    actor: TransportActorMeta,
    input: {
      campusId?: string;
      name: string;
      code?: string | null;
      vehicleId?: string | null;
      direction: TransportRouteDirection;
      termlyFeeCents: number;
      voteheadCode?: string;
      isActive?: boolean;
      notes?: string | null;
      stops?: Array<{
        stopOrder: number;
        stopName: string;
        scheduledTime?: string | null;
        latitude?: number | null;
        longitude?: number | null;
      }>;
    }
  ): TransportRouteWithStops {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const now = new Date().toISOString();
    const route: TransportRouteRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      name: input.name.trim(),
      code: input.code?.trim().toUpperCase() || null,
      vehicleId: input.vehicleId ?? null,
      direction: input.direction,
      termlyFeeCents: input.termlyFeeCents,
      voteheadCode: (input.voteheadCode || 'TRANSPORT').toUpperCase(),
      isActive: input.isActive ?? true,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    };
    this.repo.store.routes.push(route);
    const stops: TransportRouteStopRecord[] = (input.stops ?? []).map((st) => ({
      id: generateUuid(),
      routeId: route.id,
      stopOrder: st.stopOrder,
      stopName: st.stopName.trim(),
      scheduledTime: st.scheduledTime?.trim() || null,
      latitude: st.latitude ?? null,
      longitude: st.longitude ?? null,
    }));
    this.repo.store.stops.push(...stops);
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      actorUserId: actor.actorUserId,
      action: 'transport.route.created',
      entityType: 'transport_route',
      entityId: route.id,
      metadata: { name: route.name, termlyFeeCents: route.termlyFeeCents, stopCount: stops.length },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    const vehicle = route.vehicleId
      ? this.repo.store.vehicles.find((v) => v.id === route.vehicleId)
      : null;
    return {
      ...route,
      stops: stops.sort((a, b) => a.stopOrder - b.stopOrder),
      vehicleRegistration: vehicle?.registrationNumber ?? null,
      driverName: vehicle?.driverName ?? null,
      minderName: vehicle?.minderName ?? null,
      activeSubscribersCount: 0,
    };
  }

  public addRouteStop(
    actor: TransportActorMeta,
    routeId: string,
    input: {
      stopOrder: number;
      stopName: string;
      scheduledTime?: string | null;
      latitude?: number | null;
      longitude?: number | null;
    }
  ): TransportRouteStopRecord {
    const route = this.repo.store.routes.find(
      (r) => r.schoolId === actor.schoolId && r.id === routeId
    );
    if (!route) throw new ApiError(404, 'ROUTE_NOT_FOUND', 'Transport route not found.');
    this.assertCampus(actor.allowedCampusIds, route.campusId);
    const stop: TransportRouteStopRecord = {
      id: generateUuid(),
      routeId: route.id,
      stopOrder: input.stopOrder,
      stopName: input.stopName.trim(),
      scheduledTime: input.scheduledTime?.trim() || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
    };
    this.repo.store.stops.push(stop);
    this.repo.persist();
    return stop;
  }

  // ---- Student Subscriptions (emits transport.subscription_activated for Finance) ----
  public listSubscriptions(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { routeId?: string; studentId?: string; status?: TransportSubscriptionStatus }
  ): StudentTransportSubscriptionRecord[] {
    return this.repo.store.subscriptions
      .filter((s) => {
        if (s.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(s.campusId)) return false;
        if (filters?.routeId && s.routeId !== filters.routeId) return false;
        if (filters?.studentId && s.studentId !== filters.studentId) return false;
        if (filters?.status && s.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createSubscription(
    actor: TransportActorMeta,
    input: {
      studentId: string;
      routeId: string;
      stopId?: string | null;
      academicTermId?: string | null;
      termLabel?: string;
      subscriptionType: TransportSubscriptionType;
      feeCents?: number;
    }
  ): StudentTransportSubscriptionRecord {
    const db = this.repo.getDb();
    const student = db.tables.students.find(
      (st) => st.schoolId === actor.schoolId && st.id === input.studentId && st.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const route = this.repo.store.routes.find(
      (r) => r.schoolId === actor.schoolId && r.id === input.routeId
    );
    if (!route) throw new ApiError(404, 'ROUTE_NOT_FOUND', 'Transport route not found.');
    this.assertCampus(actor.allowedCampusIds, route.campusId);

    const stop = input.stopId
      ? this.repo.store.stops.find((s) => s.routeId === route.id && s.id === input.stopId) ?? null
      : null;

    const term = input.academicTermId
      ? db.tables.terms.find((t) => t.id === input.academicTermId)
      : db.tables.terms.find((t) => t.schoolId === actor.schoolId && t.status === 'ACTIVE');

    const defaultFee =
      input.subscriptionType === 'TWO_WAY'
        ? route.termlyFeeCents
        : Math.round(route.termlyFeeCents * 0.6);
    const feeCents = input.feeCents ?? defaultFee;
    const now = new Date().toISOString();

    const record: StudentTransportSubscriptionRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: route.campusId,
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`.trim(),
      admissionNumber: student.admissionNumber,
      routeId: route.id,
      routeName: route.name,
      stopId: stop?.id ?? null,
      stopName: stop?.stopName ?? null,
      academicTermId: term?.id ?? null,
      termLabel: input.termLabel?.trim() || term?.name || 'Current Term',
      subscriptionType: input.subscriptionType,
      feeCents,
      status: 'ACTIVE',
      financeBilledInvoiceId: null,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.store.subscriptions.push(record);
    this.repo.persist();

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: route.campusId,
      actorUserId: actor.actorUserId,
      action: 'transport.subscription.activated',
      entityType: 'transport_subscription',
      entityId: record.id,
      metadata: {
        studentId: student.id,
        routeId: route.id,
        subscriptionType: record.subscriptionType,
        feeCents,
      },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    this.events.emit({
      name: 'transport.subscription_activated',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: route.campusId,
      payload: {
        subscriptionId: record.id,
        studentId: student.id,
        routeId: route.id,
        routeName: route.name,
        voteheadCode: route.voteheadCode,
        termLabel: record.termLabel,
        feeCents: record.feeCents,
      },
    });

    return record;
  }

  public updateSubscriptionStatus(
    actor: TransportActorMeta,
    subscriptionId: string,
    status: TransportSubscriptionStatus
  ): StudentTransportSubscriptionRecord {
    const idx = this.repo.store.subscriptions.findIndex(
      (s) => s.schoolId === actor.schoolId && s.id === subscriptionId
    );
    if (idx === -1) throw new ApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');
    this.assertCampus(actor.allowedCampusIds, this.repo.store.subscriptions[idx].campusId);
    this.repo.store.subscriptions[idx] = {
      ...this.repo.store.subscriptions[idx],
      status,
      updatedAt: new Date().toISOString(),
    };
    this.repo.persist();
    return this.repo.store.subscriptions[idx];
  }

  // ---- Daily Trips & Chain-of-Custody Boarding ----
  public listTrips(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { tripDate?: string; routeId?: string }
  ): Array<TransportTripRecord & { boardedCount: number; totalCount: number; handedOverCount: number }> {
    return this.repo.store.trips
      .filter((t) => {
        if (t.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(t.campusId)) return false;
        if (filters?.tripDate && t.tripDate !== filters.tripDate) return false;
        if (filters?.routeId && t.routeId !== filters.routeId) return false;
        return true;
      })
      .map((t) => {
        const logs = this.repo.store.boardingLogs.filter((l) => l.tripId === t.id);
        return {
          ...t,
          totalCount: logs.length,
          boardedCount: logs.filter((l) =>
            l.status === 'BOARDED' || l.status === 'ALIGHTED' || l.status === 'HANDED_OVER'
          ).length,
          handedOverCount: logs.filter((l) => l.status === 'HANDED_OVER').length,
        };
      })
      .sort((a, b) => b.tripDate.localeCompare(a.tripDate) || b.createdAt.localeCompare(a.createdAt));
  }

  public getTripManifest(schoolId: string, allowedCampusIds: string[] | null, tripId: string): {
    trip: TransportTripRecord;
    manifest: TransportBoardingLogRecord[];
    authorizedPickupsByStudent: Record<
      string,
      Array<{ id: string; name: string; relationship: string; source: 'PARENT_LINK' | 'DELEGATED' }>
    >;
  } {
    const trip = this.repo.store.trips.find((t) => t.schoolId === schoolId && t.id === tripId);
    if (!trip) throw new ApiError(404, 'TRIP_NOT_FOUND', 'Trip not found.');
    this.assertCampus(allowedCampusIds, trip.campusId);

    const manifest = this.repo.store.boardingLogs
      .filter((l) => l.tripId === trip.id)
      .sort((a, b) => a.studentName.localeCompare(b.studentName));

    const db = this.repo.getDb();
    const authorizedPickupsByStudent: Record<
      string,
      Array<{ id: string; name: string; relationship: string; source: 'PARENT_LINK' | 'DELEGATED' }>
    > = {};
    for (const log of manifest) {
      const list: Array<{
        id: string;
        name: string;
        relationship: string;
        source: 'PARENT_LINK' | 'DELEGATED';
      }> = [];
      for (const link of db.tables.parentStudentLinks) {
        if (
          link.schoolId === schoolId &&
          link.studentId === log.studentId &&
          link.status === 'active' &&
          link.isAuthorizedPickup
        ) {
          const user = db.tables.users.find((u) => u.id === link.parentUserId);
          list.push({
            id: link.id,
            name: user?.fullName ?? 'Authorized Guardian',
            relationship: link.relationship,
            source: 'PARENT_LINK',
          });
        }
      }
      for (const ap of db.tables.authorizedPickups) {
        if (ap.schoolId === schoolId && ap.studentId === log.studentId && ap.isActive) {
          list.push({
            id: ap.id,
            name: ap.fullName,
            relationship: ap.relationship,
            source: 'DELEGATED',
          });
        }
      }
      authorizedPickupsByStudent[log.studentId] = list;
    }

    return { trip, manifest, authorizedPickupsByStudent };
  }

  public startTrip(
    actor: TransportActorMeta,
    input: { routeId: string; tripDate: string; direction: TransportTripDirection; notes?: string | null }
  ): { trip: TransportTripRecord; manifest: TransportBoardingLogRecord[] } {
    const route = this.repo.store.routes.find(
      (r) => r.schoolId === actor.schoolId && r.id === input.routeId
    );
    if (!route) throw new ApiError(404, 'ROUTE_NOT_FOUND', 'Transport route not found.');
    this.assertCampus(actor.allowedCampusIds, route.campusId);

    const existing = this.repo.store.trips.find(
      (t) =>
        t.schoolId === actor.schoolId &&
        t.routeId === route.id &&
        t.tripDate === input.tripDate &&
        t.direction === input.direction &&
        t.status !== 'CANCELLED'
    );
    if (existing) {
      return {
        trip: existing,
        manifest: this.repo.store.boardingLogs.filter((l) => l.tripId === existing.id),
      };
    }

    const vehicle = route.vehicleId
      ? this.repo.store.vehicles.find((v) => v.id === route.vehicleId)
      : null;
    const now = new Date().toISOString();
    const trip: TransportTripRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: route.campusId,
      routeId: route.id,
      routeName: route.name,
      vehicleId: vehicle?.id ?? null,
      vehicleRegistration: vehicle?.registrationNumber ?? null,
      tripDate: input.tripDate,
      direction: input.direction,
      driverStaffId: vehicle?.driverStaffId ?? null,
      minderStaffId: vehicle?.minderStaffId ?? null,
      status: 'IN_PROGRESS',
      startedAt: now,
      completedAt: null,
      gateDepartureAt: input.direction === 'EVENING' ? now : null,
      gateArrivalAt: null,
      gateLoggedByUserId: null,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    };

    const subs = this.repo.store.subscriptions.filter((s) => {
      if (s.routeId !== route.id || s.status !== 'ACTIVE') return false;
      if (input.direction === 'MORNING' && s.subscriptionType === 'ONE_WAY_EVENING') return false;
      if (input.direction === 'EVENING' && s.subscriptionType === 'ONE_WAY_MORNING') return false;
      return true;
    });

    const manifest: TransportBoardingLogRecord[] = subs.map((s) => ({
      id: generateUuid(),
      tripId: trip.id,
      schoolId: actor.schoolId,
      campusId: route.campusId,
      studentId: s.studentId,
      studentName: s.studentName,
      admissionNumber: s.admissionNumber,
      stopName: s.stopName,
      status: 'PENDING',
      boardedAt: null,
      alightedAt: null,
      handedOverAt: null,
      receivedByName: null,
      receivedByParentLinkId: null,
      verifiedAuthorizedPickup: false,
      recordedByUserId: null,
      notes: null,
      updatedAt: now,
    }));

    this.repo.store.trips.push(trip);
    this.repo.store.boardingLogs.push(...manifest);
    this.repo.persist();
    return { trip, manifest };
  }

  public logGateMovement(
    actor: TransportActorMeta,
    tripId: string,
    input: { event: 'DEPARTURE' | 'ARRIVAL'; timestamp?: string; notes?: string | null }
  ): TransportTripRecord {
    const idx = this.repo.store.trips.findIndex(
      (t) => t.schoolId === actor.schoolId && t.id === tripId
    );
    if (idx === -1) throw new ApiError(404, 'TRIP_NOT_FOUND', 'Trip not found.');
    const existing = this.repo.store.trips[idx];
    this.assertCampus(actor.allowedCampusIds, existing.campusId);
    const ts = input.timestamp ?? new Date().toISOString();
    const updated: TransportTripRecord = {
      ...existing,
      gateDepartureAt: input.event === 'DEPARTURE' ? ts : existing.gateDepartureAt,
      gateArrivalAt: input.event === 'ARRIVAL' ? ts : existing.gateArrivalAt,
      gateLoggedByUserId: actor.actorUserId,
      status: input.event === 'ARRIVAL' && existing.direction === 'MORNING' ? 'COMPLETED' : existing.status,
      completedAt:
        input.event === 'ARRIVAL' && existing.direction === 'MORNING' ? ts : existing.completedAt,
      notes: input.notes?.trim() || existing.notes,
      updatedAt: new Date().toISOString(),
    };
    this.repo.store.trips[idx] = updated;
    this.repo.persist();
    return updated;
  }

  public recordBoarding(
    actor: TransportActorMeta,
    tripId: string,
    input: {
      studentId: string;
      status: TransportBoardingStatus;
      receivedByName?: string | null;
      receivedByParentLinkId?: string | null;
      notes?: string | null;
    }
  ): TransportBoardingLogRecord {
    const trip = this.repo.store.trips.find(
      (t) => t.schoolId === actor.schoolId && t.id === tripId
    );
    if (!trip) throw new ApiError(404, 'TRIP_NOT_FOUND', 'Trip not found.');
    this.assertCampus(actor.allowedCampusIds, trip.campusId);

    const logIdx = this.repo.store.boardingLogs.findIndex(
      (l) => l.tripId === trip.id && l.studentId === input.studentId
    );
    if (logIdx === -1) {
      throw new ApiError(404, 'BOARDING_ENTRY_NOT_FOUND', 'Student is not on this trip manifest.');
    }

    let verifiedAuthorized = false;
    let resolvedReceiver = input.receivedByName?.trim() || null;

    if (input.status === 'HANDED_OVER') {
      const db = this.repo.getDb();
      const matchedLink = input.receivedByParentLinkId
        ? db.tables.parentStudentLinks.find(
            (l) =>
              l.id === input.receivedByParentLinkId &&
              l.studentId === input.studentId &&
              l.status === 'active' &&
              l.isAuthorizedPickup
          )
        : null;
      const matchedDelegated = input.receivedByParentLinkId
        ? db.tables.authorizedPickups.find(
            (p) =>
              p.id === input.receivedByParentLinkId &&
              p.studentId === input.studentId &&
              p.isActive
          )
        : null;
      if (matchedLink) {
        verifiedAuthorized = true;
        const user = db.tables.users.find((u) => u.id === matchedLink.parentUserId);
        resolvedReceiver = resolvedReceiver ?? user?.fullName ?? 'Authorized Guardian';
      } else if (matchedDelegated) {
        verifiedAuthorized = true;
        resolvedReceiver = resolvedReceiver ?? matchedDelegated.fullName;
      } else {
        throw new ApiError(
          403,
          'PICKUP_NOT_AUTHORIZED',
          'Handover requires selecting an authorized pickup guardian from the student profile.'
        );
      }
    }

    const now = new Date().toISOString();
    const prev = this.repo.store.boardingLogs[logIdx];
    const updated: TransportBoardingLogRecord = {
      ...prev,
      status: input.status,
      boardedAt: input.status === 'BOARDED' ? (prev.boardedAt ?? now) : prev.boardedAt,
      alightedAt: input.status === 'ALIGHTED' ? now : prev.alightedAt,
      handedOverAt: input.status === 'HANDED_OVER' ? now : prev.handedOverAt,
      receivedByName: resolvedReceiver ?? prev.receivedByName,
      receivedByParentLinkId: input.receivedByParentLinkId ?? prev.receivedByParentLinkId,
      verifiedAuthorizedPickup: verifiedAuthorized || prev.verifiedAuthorizedPickup,
      recordedByUserId: actor.actorUserId,
      notes: input.notes?.trim() || prev.notes,
      updatedAt: now,
    };

    this.repo.store.boardingLogs[logIdx] = updated;
    this.repo.persist();

    if (input.status === 'BOARDED') {
      this.events.emit({
        name: 'transport.student_boarded',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: trip.campusId,
        payload: { tripId: trip.id, studentId: input.studentId, routeName: trip.routeName },
      });
    } else if (input.status === 'HANDED_OVER') {
      this.events.emit({
        name: 'transport.student_handed_over',
        occurredAt: now,
        requestId: actor.requestId,
        actorUserId: actor.actorUserId,
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: trip.campusId,
        payload: {
          tripId: trip.id,
          studentId: input.studentId,
          receivedByName: updated.receivedByName,
        },
      });
    }

    return updated;
  }

  public getParentTransportOverview(schoolId: string, parentUserId: string) {
    const db = this.repo.getDb();
    const linkedStudentIds = db.tables.parentStudentLinks
      .filter((l) => l.schoolId === schoolId && l.parentUserId === parentUserId && l.status === 'active')
      .map((l) => l.studentId);

    const subscriptions = this.repo.store.subscriptions.filter(
      (s) => s.schoolId === schoolId && linkedStudentIds.includes(s.studentId) && s.status === 'ACTIVE'
    );
    const recentLogs = this.repo.store.boardingLogs
      .filter((l) => l.schoolId === schoolId && linkedStudentIds.includes(l.studentId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 20);
    return { subscriptions, recentLogs };
  }
}
