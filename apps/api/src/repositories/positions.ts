import type { NewPosition } from '@kitnidoor/shared';
import { desc, eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { readPoint } from '../db/geo.ts';
import { positionPings } from '../db/schema.ts';

/** Returns false if this point was already stored, so a retry is harmless. */
export async function insertPosition(
  db: Database,
  routeId: string,
  position: NewPosition,
): Promise<boolean> {
  const saved = await db
    .insert(positionPings)
    .values({ ...position, recordedAt: new Date(position.recordedAt), routeId })
    .onConflictDoNothing({ target: positionPings.id })
    .returning({ id: positionPings.id });
  return saved.length > 0;
}

export async function findLatestPosition(db: Database, routeId: string) {
  const [latest] = await db
    .select({
      location: readPoint(positionPings.location),
      accuracyM: positionPings.accuracyM,
      recordedAt: positionPings.recordedAt,
    })
    .from(positionPings)
    .where(eq(positionPings.routeId, routeId))
    .orderBy(desc(positionPings.recordedAt))
    .limit(1);
  return latest;
}
