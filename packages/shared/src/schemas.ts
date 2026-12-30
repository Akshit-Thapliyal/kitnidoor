import { z } from 'zod';
import { orgSummarySchema } from './accounts.ts';

/** [longitude, latitude], the same order as GeoJSON. */
export const coordinatesSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
export type Coordinates = z.infer<typeof coordinatesSchema>;

export const newPositionSchema = z.strictObject({
  /** Made on the device, so that sending the same point twice stores it once. */
  id: z.uuid(),
  location: coordinatesSchema,
  accuracyM: z.number().nonnegative().max(100_000),
  recordedAt: z.iso.datetime(),
});
export type NewPosition = z.infer<typeof newPositionSchema>;

export const routeSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  code: z.string(),
  color: z.string(),
  lengthM: z.number(),
});
export type RouteSummary = z.infer<typeof routeSummarySchema>;

export const stopSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  seq: z.number().int(),
  distanceM: z.number(),
  plannedOffsetS: z.number().int().nullable(),
  location: coordinatesSchema,
});
export type Stop = z.infer<typeof stopSchema>;

export const routeDetailSchema = routeSummarySchema.extend({
  path: z.array(coordinatesSchema),
  stops: z.array(stopSchema),
  timeZone: z.string(),
  /** Null if the route has no timetable. */
  nextDepartureAt: z.iso.datetime().nullable(),
});
export type RouteDetail = z.infer<typeof routeDetailSchema>;

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const riderHomeSchema = z.object({
  org: orgSummarySchema,
  routes: z.array(routeSummarySchema.extend({ isLive: z.boolean() })),
});
export type RiderHome = z.infer<typeof riderHomeSchema>;
