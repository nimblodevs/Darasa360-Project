export type TransportRouteDirection = 'MORNING_PICKUP' | 'EVENING_DROP' | 'BOTH';
export type TransportSubscriptionType = 'ONE_WAY_MORNING' | 'ONE_WAY_EVENING' | 'TWO_WAY';
export type TransportSubscriptionStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED';
export type TransportTripDirection = 'MORNING' | 'EVENING';
export type TransportTripStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type TransportBoardingStatus = 'PENDING' | 'BOARDED' | 'ALIGHTED' | 'ABSENT' | 'HANDED_OVER';
export type TransportVehicleStatus = 'ACTIVE' | 'MAINTENANCE' | 'RETIRED';

export interface TransportVehicleRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  registrationNumber: string;
  makeModel: string | null;
  capacity: number;
  driverStaffId: string | null;
  driverName: string | null;
  minderStaffId: string | null;
  minderName: string | null;
  psvInsuranceExpiry: string | null; // YYYY-MM-DD
  ntsaInspectionExpiry: string | null;
  speedGovernorCertExpiry: string | null;
  tlbLicenseExpiry: string | null;
  status: TransportVehicleStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransportRouteStopRecord {
  id: string;
  routeId: string;
  stopOrder: number;
  stopName: string;
  scheduledTime: string | null; // HH:mm
  latitude: number | null;
  longitude: number | null;
}

export interface TransportRouteRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  name: string;
  code: string | null;
  vehicleId: string | null;
  direction: TransportRouteDirection;
  termlyFeeCents: number;
  voteheadCode: string;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransportRouteWithStops extends TransportRouteRecord {
  stops: TransportRouteStopRecord[];
  vehicleRegistration: string | null;
  driverName: string | null;
  minderName: string | null;
  activeSubscribersCount: number;
}

export interface StudentTransportSubscriptionRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  routeId: string;
  routeName: string;
  stopId: string | null;
  stopName: string | null;
  academicTermId: string | null;
  termLabel: string;
  subscriptionType: TransportSubscriptionType;
  feeCents: number;
  status: TransportSubscriptionStatus;
  financeBilledInvoiceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransportTripRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string;
  routeId: string;
  routeName: string;
  vehicleId: string | null;
  vehicleRegistration: string | null;
  tripDate: string; // YYYY-MM-DD
  direction: TransportTripDirection;
  driverStaffId: string | null;
  minderStaffId: string | null;
  status: TransportTripStatus;
  startedAt: string | null;
  completedAt: string | null;
  gateDepartureAt: string | null;
  gateArrivalAt: string | null;
  gateLoggedByUserId: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransportBoardingLogRecord {
  id: string;
  tripId: string;
  schoolId: string;
  campusId: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  stopName: string | null;
  status: TransportBoardingStatus;
  boardedAt: string | null;
  alightedAt: string | null;
  handedOverAt: string | null;
  receivedByName: string | null;
  receivedByParentLinkId: string | null;
  verifiedAuthorizedPickup: boolean;
  recordedByUserId: string | null;
  notes: string | null;
  updatedAt: string;
}

export interface TransportComplianceAlertItem {
  vehicleId: string;
  registrationNumber: string;
  campusId: string;
  certificateType:
    | 'PSV_INSURANCE'
    | 'NTSA_INSPECTION'
    | 'SPEED_GOVERNOR'
    | 'TLB_LICENSE';
  label: string;
  expiryDate: string;
  daysRemaining: number;
  severity: 'EXPIRED' | 'EXPIRING_SOON';
}

export interface TransportStoreState {
  vehicles: TransportVehicleRecord[];
  routes: TransportRouteRecord[];
  stops: TransportRouteStopRecord[];
  subscriptions: StudentTransportSubscriptionRecord[];
  trips: TransportTripRecord[];
  boardingLogs: TransportBoardingLogRecord[];
}

export function createEmptyTransportState(): TransportStoreState {
  return {
    vehicles: [],
    routes: [],
    stops: [],
    subscriptions: [],
    trips: [],
    boardingLogs: [],
  };
}
