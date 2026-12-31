import { z } from 'zod';

/** The middle of the map. Metres on the map are counted from here. */
export const CITY_CENTER = { lng: 78.04, lat: 30.33 } as const;

export const RIDE_KINDS = ['bus', 'vikram'] as const;
export const rideKindSchema = z.enum(RIDE_KINDS);
export type RideKind = z.infer<typeof rideKindSchema>;

export const MOST_RIDE_POINTS = 1800;
/** Longitude, latitude and seconds since the start. */
const ridePointSchema = z.tuple([
  z.number().min(77).max(79),
  z.number().min(29.5).max(31),
  z
    .number()
    .min(0)
    .max(6 * 3600),
]);
export type RidePoint = z.infer<typeof ridePointSchema>;

/**
 * A ride on a public bus or Vikram, already laid onto the roads by the phone. Nothing in it says
 * who rode.
 */
export const newRideSchema = z.object({
  kind: rideKindSchema,
  /** What is written on the front, if the rider noted it. */
  line: z.string().trim().max(40).default(''),
  startedAt: z.iso.datetime(),
  points: z.array(ridePointSchema).min(10).max(MOST_RIDE_POINTS),
});
export type NewRide = z.input<typeof newRideSchema>;

export const savedRideSchema = z.object({
  id: z.uuid(),
  /** Only the phone that shared the ride knows it, and can delete the ride with it. */
  deleteCode: z.string(),
  lengthM: z.number(),
  seconds: z.number(),
});
export type SavedRide = z.infer<typeof savedRideSchema>;
export const deleteRideSchema = z.object({ deleteCode: z.string().min(20).max(100) });
