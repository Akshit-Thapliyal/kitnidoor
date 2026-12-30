import { z } from 'zod';
import { coordinatesSchema, newPositionSchema } from './schemas.ts';

/** A trip without any point for this long is over: the driver forgot to end it. */
export const SILENT_TRIP_MS = 20 * 60 * 1000;
export const MAX_POINTS_PER_BATCH = 100;

export const newTripSchema = z.strictObject({
  lineId: z.uuid(),
  vehicleId: z.uuid(),
  /** One of the departures offered to the driver, or null for an extra trip. */
  plannedStartAt: z.iso.datetime().nullable(),
});
export type NewTrip = z.infer<typeof newTripSchema>;

export const endReasonSchema = z.enum(['driver', 'dispatcher', 'silent']);
export type EndReason = z.infer<typeof endReasonSchema>;

export const tripSchema = z.object({
  id: z.uuid(),
  lineId: z.uuid(),
  routeName: z.string(),
  routeCode: z.string(),
  routeColor: z.string(),
  vehicle: z.string(),
  driver: z.string(),
  plannedStartAt: z.iso.datetime().nullable(),
  startedAt: z.iso.datetime(),
  lastPointAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  endReason: endReasonSchema.nullable(),
});
export type Trip = z.infer<typeof tripSchema>;

export const incidentSchema = z.object({
  kind: z.enum(['silent', 'off_route', 'stalled', 'late']),
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
});
export type Incident = z.infer<typeof incidentSchema>;

export const tripPageSchema = z.object({
  timeZone: z.string(),
  trips: z.array(tripSchema),
  hasMore: z.boolean(),
});
export type TripPage = z.infer<typeof tripPageSchema>;

export const tripDetailSchema = tripSchema.extend({
  timeZone: z.string(),
  incidents: z.array(incidentSchema),
  stops: z.array(
    z.object({
      name: z.string(),
      arrivedAt: z.iso.datetime().nullable(),
      departedAt: z.iso.datetime().nullable(),
    }),
  ),
});
export type TripDetail = z.infer<typeof tripDetailSchema>;

/** Everything the driver's screen needs, in one answer. */
export const driverHomeSchema = z.object({
  orgName: z.string(),
  timeZone: z.string(),
  routes: z.array(
    z.object({
      lineId: z.uuid(),
      name: z.string(),
      code: z.string(),
      color: z.string(),
      /** Departures around now, for the driver to choose from. */
      departures: z.array(z.iso.datetime()),
    }),
  ),
  vehicles: z.array(z.object({ id: z.uuid(), label: z.string() })),
  activeTrip: tripSchema.nullable(),
});
export type DriverHome = z.infer<typeof driverHomeSchema>;

export const pointBatchSchema = z.strictObject({
  points: z.array(newPositionSchema).min(1).max(MAX_POINTS_PER_BATCH),
});

/**
 * One point as Android's location service sends it, without the app's own code. Unknown fields are
 * dropped, because the plugin decides what else it adds.
 */
export const nativePointSchema = z
  .object({
    latitude: z.number(),
    longitude: z.number(),
    accuracy: z.number(),
    time: z.number().int().positive().max(8.64e15),
  })
  .transform(({ latitude, longitude, accuracy, time }) => ({
    location: [longitude, latitude],
    accuracyM: accuracy,
    recordedAt: new Date(time).toISOString(),
  }));

export const batchResultSchema = z.object({
  /** Points that moved the trip forward. */
  used: z.number().int(),
  /** True if every point was too inexact to use, so the phone can ask for a clearer view of the sky. */
  isWeak: z.boolean(),
});
export type BatchResult = z.infer<typeof batchResultSchema>;

/** Where an arrival time comes from, so that the page can say how far to trust it. */
export const predictionBasisSchema = z.object({
  method: z.enum(['distance', 'roads', 'history']),
  /** Finished trips on this route that it has learned from. */
  tripCount: z.number().int(),
});
export type PredictionBasis = z.infer<typeof predictionBasisSchema>;

export const liveTripSchema = z.object({
  id: z.uuid(),
  vehicle: z.string(),
  /** Null until the first usable point. */
  position: z
    .object({
      location: coordinatesSchema,
      /** Direction of travel along the route in degrees from north, or null if not on it. */
      headingDeg: z.number().nullable(),
      /** Worked out by the server, because a rider's own clock may be wrong. */
      ageS: z.number().nonnegative(),
    })
    .nullable(),
  distanceM: z.number().nullable(),
  isOffRoute: z.boolean(),
  arrivals: z.array(
    z.object({
      stopId: z.uuid(),
      etaS: z.number(),
      earliestS: z.number(),
      latestS: z.number(),
      /** Be at the stop by then, and 9 of 10 buses are caught. */
      leaveS: z.number(),
    }),
  ),
  basis: predictionBasisSchema,
  /** Stops this bus has already reached. */
  passed: z.array(z.object({ stopId: z.uuid(), at: z.iso.datetime() })),
});
export type LiveTrip = z.infer<typeof liveTripSchema>;

/** The same message over HTTP and over the WebSocket. Always complete, never a difference. */
export const liveLineSchema = z.object({ trips: z.array(liveTripSchema) });
export type LiveLine = z.infer<typeof liveLineSchema>;

export const liveOrgSchema = z.object({
  trips: z.array(
    liveTripSchema.omit({ arrivals: true, basis: true, passed: true }).extend({
      trip: tripSchema,
      /** What is wrong now. */
      incidents: z.array(incidentSchema),
    }),
  ),
});
export type LiveOrg = z.infer<typeof liveOrgSchema>;

export const deviceCodeSchema = z.object({ code: z.string(), expiresAt: z.iso.datetime() });
export type DeviceCode = z.infer<typeof deviceCodeSchema>;

export const linkDeviceSchema = z.strictObject({
  code: z.string().min(8).max(20),
  label: z.string().trim().min(1).max(60),
});
export type LinkDevice = z.infer<typeof linkDeviceSchema>;

export const linkedDeviceSchema = z.object({ token: z.string(), slug: z.string() });
export type LinkedDevice = z.infer<typeof linkedDeviceSchema>;

export const deviceSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  driver: z.string(),
  lastSeenAt: z.iso.datetime().nullable(),
});
export type Device = z.infer<typeof deviceSchema>;
