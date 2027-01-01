import type { Fix } from '@kitnidoor/routing';
import { MOST_RIDE_POINTS, rideKindSchema, type RideKind } from '@kitnidoor/shared';
import { z } from 'zod';

/** A ride on this phone. Nobody else has it until its rider shares it. */
export interface Recording {
  kind: RideKind;
  line: string;
  startedAt: string;
  /** How long the rider waited, or null if they did not say. */
  waitS: number | null;
  fixes: Fix[];
  isOver: boolean;
  /** Made up by the page, to show how it works. It can never be shared. */
  isSimulated: boolean;
}
const recordingSchema: z.ZodType<Recording> = z.object({
  kind: rideKindSchema,
  line: z.string(),
  startedAt: z.iso.datetime(),
  // Recordings from before this question have no answer.
  waitS: z.number().nullable().default(null),
  fixes: z.array(
    z.object({ at: z.tuple([z.number(), z.number()]), timeS: z.number(), accuracyM: z.number() }),
  ),
  isOver: z.boolean(),
  isSimulated: z.boolean(),
});
/** A ride that this phone shared, with the code to delete it. */
const sharedSchema = z.object({
  id: z.string(),
  deleteCode: z.string(),
  kind: rideKindSchema,
  line: z.string(),
  startedAt: z.string(),
  lengthM: z.number(),
});
export type SharedRide = z.infer<typeof sharedSchema>;

const RECORDING_KEY = 'kitnidoor.ride';
const SHARED_KEY = 'kitnidoor.shared-rides';

function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    return schema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null')).data ?? null;
  } catch {
    return null;
  }
}
/** Returns false if the phone has no room, or forbids storing. */
function write(key: string, value: unknown): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** A ride survives a reload, or a browser that was closed by the phone to save memory. */
export const loadRecording = () => read(RECORDING_KEY, recordingSchema);
export const saveRecording = (recording: Recording | null) => write(RECORDING_KEY, recording);
export const loadShared = () => read(SHARED_KEY, z.array(sharedSchema)) ?? [];
export const saveShared = (rides: SharedRide[]) => write(SHARED_KEY, rides);

/** The server takes a limited number of places. More than this is a very long ride. */
export function fewEnough<T>(items: readonly T[], most = MOST_RIDE_POINTS): T[] {
  if (items.length <= most) return [...items];
  const every = (items.length - 1) / (most - 1);
  return Array.from({ length: most }, (_, index) => items[Math.round(index * every)]!);
}
