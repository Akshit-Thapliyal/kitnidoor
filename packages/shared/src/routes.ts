import { z } from 'zod';
import { coordinatesSchema } from './schemas.ts';

export const MAX_LINE_POINTS = 2000;
export const MAX_STOPS = 100;

export const routeStatusSchema = z.enum(['draft', 'published', 'retired']);
export type RouteStatus = z.infer<typeof routeStatusSchema>;

const name = z.string().trim().min(1, 'Enter a name.').max(80, 'Use at most 80 characters.');

/** The dispatcher's own list, including drafts. `id` is one version; `lineId` is the route itself. */
export const editorSummarySchema = z.object({
  id: z.uuid(),
  lineId: z.uuid(),
  status: z.enum(['draft', 'published']),
  name: z.string(),
  code: z.string(),
  color: z.string(),
  lengthM: z.number(),
});
export type EditorSummary = z.infer<typeof editorSummarySchema>;

export const departureSchema = z.strictObject({
  weekdays: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'Choose at least one day.')
    .max(7)
    .refine((days) => new Set(days).size === days.length, 'A day is listed twice.'),
  localTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 07:30.'),
});
export type DepartureInput = z.infer<typeof departureSchema>;

const draftStopSchema = z.strictObject({
  name,
  location: coordinatesSchema,
  plannedOffsetS: z.number().int().min(0).max(86_400).nullable(),
});
export type DraftStop = z.infer<typeof draftStopSchema>;

/** Everything the editor holds. It may be unfinished; the full rules apply when publishing. */
export const routeDraftSchema = z.strictObject({
  name,
  code: z.string().trim().min(1, 'Enter a short code.').max(6, 'Use at most 6 characters.'),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour.'),
  path: z.array(coordinatesSchema).max(MAX_LINE_POINTS),
  stops: z.array(draftStopSchema).max(MAX_STOPS),
  departures: z.array(departureSchema).max(50),
});
export type RouteDraft = z.infer<typeof routeDraftSchema>;

export const newRouteSchema = routeDraftSchema.pick({ name: true, code: true, color: true });
export type NewRouteInput = z.infer<typeof newRouteSchema>;

export const routeVersionSchema = routeDraftSchema.extend({
  id: z.uuid(),
  lineId: z.uuid(),
  status: routeStatusSchema,
});
export type RouteVersion = z.infer<typeof routeVersionSchema>;

/** White text sits on this colour, so it must be dark enough to read (WCAG contrast of 4.5). */
export const ROUTE_COLORS = ['#0b6e4f', '#1d4ed8', '#9f1239', '#6d28d9', '#9a3412', '#155e75'];

export const vehicleSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  archived: z.boolean(),
});
export type Vehicle = z.infer<typeof vehicleSchema>;

const label = z.string().trim().min(1, 'Enter a name.').max(40, 'Use at most 40 characters.');
export const newVehicleSchema = z.strictObject({ label });
export const vehicleUpdateSchema = z
  .strictObject({ label, archived: z.boolean() })
  .partial()
  .refine((update) => Object.keys(update).length > 0, 'Nothing to change.');
export type VehicleUpdate = z.infer<typeof vehicleUpdateSchema>;
