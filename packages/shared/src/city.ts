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
  /** How long the rider waited for it, if they said so. It shows how often a route runs. */
  waitS: z.number().int().min(0).max(7200).nullable().default(null),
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

const lngLatSchema = z.tuple([z.number(), z.number()]);
const secondsOfDaySchema = z.number().min(0).max(86_400);
/** One direction of a route that was found in shared rides. */
export const cityRouteSchema = z.object({
  id: z.string(),
  kind: rideKindSchema,
  /** What most riders read on the front. Empty if nobody noted it. */
  name: z.string(),
  line: z.array(lngLatSchema).min(2),
  lengthM: z.number(),
  /** How many rides prove it. */
  rides: z.number().int(),
  /** Usual wait, or null if too few riders told theirs. */
  waitS: z.number().nullable(),
  /** The times of day between which it was seen. */
  seenS: z.tuple([secondsOfDaySchema, secondsOfDaySchema]),
  /** How long a ride takes in each hour of the day, against its usual time. */
  paceByHour: z.array(z.number().positive()).length(24),
  stops: z
    .array(
      z.object({
        at: lngLatSchema,
        /** Which point of the line it is. */
        index: z.number().int(),
        /** Usual seconds since the first stop. */
        afterS: z.number(),
        /** Rides that began or ended here, and rides on which the vehicle stood here. */
        riders: z.number().int(),
        halts: z.number().int(),
      }),
    )
    .min(2),
});
export type CityRoute = z.infer<typeof cityRouteSchema>;
/**
 * Usual traffic, learned from the same rides. Each road has one sign for its calm hours and one for
 * each hour of the day (see packages/transit/src/traffic.ts).
 */
export const cityTrafficSchema = z.object({
  /** Roads are numbers in one version of our road file. */
  roadsVersion: z.string(),
  ways: z.array(z.tuple([z.number().int().min(0), z.string().length(25)])),
});
export type CityTraffic = z.infer<typeof cityTrafficSchema>;
export const cityNetworkSchema = z.object({
  /** True for the invented example. Then every page that shows it must say so. */
  isSimulated: z.boolean(),
  /** All rides that were looked at. */
  rides: z.number().int(),
  routes: z.array(cityRouteSchema),
  traffic: cityTrafficSchema,
});
export type CityNetwork = z.infer<typeof cityNetworkSchema>;
