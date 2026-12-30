import { z } from 'zod';

/** Workspaces of the public demo. They exist only in the server's memory. */
export const DEMO_SLUG = 'demo';
export const DEMO_SCHOOL_SLUG = 'demo-school';
export const isDemo = (slug: string) => slug === DEMO_SLUG || slug === DEMO_SCHOOL_SLUG;

/** The next buses at one stop, as on a sign. */
export const boardSchema = z.object({
  stop: z.string(),
  timeZone: z.string(),
  rows: z.array(
    z.object({
      tripId: z.uuid(),
      lineId: z.uuid(),
      stopId: z.uuid(),
      code: z.string(),
      color: z.string(),
      to: z.string(),
      /** From the live position, or null if the bus has not started. */
      etaS: z.number().nullable(),
      /** By the timetable. */
      plannedAt: z.iso.datetime(),
    }),
  ),
});
export type Board = z.infer<typeof boardSchema>;
