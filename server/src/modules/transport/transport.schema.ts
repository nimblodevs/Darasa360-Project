import { z } from 'zod';

const optionalDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format')
  .optional()
  .nullable()
  .or(z.literal('').transform(() => null));

export const createVehicleSchema = z.object({
  campusId: z.string().uuid().optional(),
  registrationNumber: z.string().trim().min(3).max(24).transform((v) => v.toUpperCase()),
  makeModel: z.string().trim().max(80).optional().nullable(),
  capacity: z.number().int().min(1).max(120),
  driverStaffId: z.string().uuid().optional().nullable(),
  minderStaffId: z.string().uuid().optional().nullable(),
  psvInsuranceExpiry: optionalDate,
  ntsaInspectionExpiry: optionalDate,
  speedGovernorCertExpiry: optionalDate,
  tlbLicenseExpiry: optionalDate,
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'RETIRED']).optional().default('ACTIVE'),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const updateVehicleSchema = createVehicleSchema.partial();

export const routeStopInputSchema = z.object({
  stopOrder: z.number().int().min(1).max(100),
  stopName: z.string().trim().min(2).max(120),
  scheduledTime: z.string().trim().max(10).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
});

export const createRouteSchema = z.object({
  campusId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(140),
  code: z.string().trim().max(24).optional().nullable(),
  vehicleId: z.string().uuid().optional().nullable(),
  direction: z.enum(['MORNING_PICKUP', 'EVENING_DROP', 'BOTH']).default('BOTH'),
  termlyFeeCents: z.number().int().min(0).max(100_000_000),
  voteheadCode: z.string().trim().max(30).optional().default('TRANSPORT'),
  isActive: z.boolean().optional().default(true),
  notes: z.string().trim().max(400).optional().nullable(),
  stops: z.array(routeStopInputSchema).max(50).optional().default([]),
});

export const updateRouteSchema = createRouteSchema.partial();

export const createSubscriptionSchema = z.object({
  studentId: z.string().uuid('Valid student ID required'),
  routeId: z.string().uuid('Valid route ID required'),
  stopId: z.string().uuid().optional().nullable(),
  academicTermId: z.string().uuid().optional().nullable(),
  termLabel: z.string().trim().min(2).max(60).optional(),
  subscriptionType: z.enum(['ONE_WAY_MORNING', 'ONE_WAY_EVENING', 'TWO_WAY']).default('TWO_WAY'),
  feeCents: z.number().int().min(0).max(100_000_000).optional(),
});

export const updateSubscriptionStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'PAUSED', 'CANCELLED']),
});

export const startTripSchema = z.object({
  routeId: z.string().uuid('Valid route ID required'),
  tripDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  direction: z.enum(['MORNING', 'EVENING']),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const logGateMovementSchema = z.object({
  event: z.enum(['DEPARTURE', 'ARRIVAL']),
  timestamp: z.string().datetime().optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const recordBoardingSchema = z.object({
  studentId: z.string().uuid('Valid student ID required'),
  status: z.enum(['PENDING', 'BOARDED', 'ALIGHTED', 'ABSENT', 'HANDED_OVER']),
  receivedByName: z.string().trim().max(120).optional().nullable(),
  receivedByParentLinkId: z.string().uuid().optional().nullable(),
  receivedByNationalId: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});
