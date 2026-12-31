import type { Fix } from '@kitnidoor/routing';
import type { newRideSchema, RidePoint, SavedRide } from '@kitnidoor/shared';
import type { z } from 'zod';
import { cityRoads, projection } from '../city/roads.ts';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { deleteRide, insertRide } from '../repositories/city-rides.ts';
import { hashToken, newToken } from '../security/tokens.ts';

const LEAST_M = 500;
/** No bus in the valley is faster on average. Such a ride was a car on the highway, or made up. */
const FASTEST_MPS = 19;
/** The phone sends places on roads, so they must lie on roads here too. */
const ON_ROAD_M = 6;
const LEAST_SHARE_ON_ROADS = 0.8;
const OLDEST_MS = 14 * 24 * 3600_000;
const CLOCK_ERROR_MS = 5 * 60_000;
/** India has one time zone and no summer time. */
const INDIA_MS = 5.5 * 3600_000;

/**
 * Saves a ride after matching it once more. What a phone sends is never taken on trust: somebody
 * could send a line through houses.
 */
export async function shareRide(
  db: Database,
  { kind, line, startedAt, points }: z.output<typeof newRideSchema>,
  now = new Date(),
): Promise<SavedRide> {
  const startMs = Date.parse(startedAt);
  if (startMs > now.getTime() + CLOCK_ERROR_MS || startMs < now.getTime() - OLDEST_MS) {
    throw new AppError(422, 'ride_wrong_time', 'This ride is too old, or lies in the future.');
  }
  const fixes = points.map(([lng, lat, timeS]): Fix => ({
    at: projection.toMetres(lng, lat),
    timeS,
    accuracyM: ON_ROAD_M,
  }));
  // Judged by what was sent, because matching leaves out jumps that nobody can drive.
  const sentM = fixes.reduce((sum, { at: [x, y] }, index) => {
    const [beforeX, beforeY] = fixes[index - 1]?.at ?? [x, y];
    return sum + Math.hypot(x - beforeX, y - beforeY);
  }, 0);
  const sentS = (fixes.at(-1)?.timeS ?? 0) - (fixes[0]?.timeS ?? 0);
  if (sentM > sentS * FASTEST_MPS) {
    throw new AppError(422, 'ride_too_fast', 'This is faster than any bus here.');
  }
  const { matcher } = await cityRoads();
  const pieces = matcher.match(fixes);
  const placed = pieces.flatMap((piece) => piece.placed);
  const lengthM = pieces.reduce((sum, piece) => sum + (piece.placed.at(-1)?.drivenM ?? 0), 0);
  const seconds = (placed.at(-1)?.timeS ?? 0) - (placed[0]?.timeS ?? 0);
  if (lengthM < LEAST_M) {
    throw new AppError(422, 'ride_too_short', 'This ride is too short to learn from.');
  }
  if (placed.length < fixes.length * LEAST_SHARE_ON_ROADS) {
    throw new AppError(422, 'ride_off_road', 'Most of this ride is not on roads that we know.');
  }
  const local = new Date(startMs + INDIA_MS);
  const deleteCode = newToken();
  const id = await insertRide(db, {
    kind,
    line,
    day: local.toISOString().slice(0, 10),
    startS: Math.floor((local.getTime() % 86_400_000) / 1000),
    points: placed.map(({ at, timeS }): RidePoint => {
      const [lng, lat] = projection.toLngLat(...at);
      return [Number(lng.toFixed(5)), Number(lat.toFixed(5)), Math.round(timeS)];
    }),
    lengthM: Math.round(lengthM),
    seconds: Math.round(seconds),
    deleteCodeHash: hashToken(deleteCode),
  });
  return { id, deleteCode, lengthM: Math.round(lengthM), seconds: Math.round(seconds) };
}

export async function withdrawRide(db: Database, id: string, deleteCode: string): Promise<void> {
  if (!(await deleteRide(db, id, hashToken(deleteCode)))) throw notFound('This ride');
}
