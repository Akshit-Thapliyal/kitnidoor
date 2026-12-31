import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { cityRides } from '../db/schema.ts';

export async function insertRide(
  db: Database,
  ride: Omit<typeof cityRides.$inferInsert, 'id'>,
): Promise<string> {
  const [row] = await db.insert(cityRides).values(ride).returning({ id: cityRides.id });
  if (!row) throw new Error('The ride was not saved');
  return row.id;
}

/** Returns false if there is no such ride, or the code is another one's. */
export async function deleteRide(
  db: Database,
  id: string,
  deleteCodeHash: string,
): Promise<boolean> {
  const deleted = await db
    .delete(cityRides)
    .where(and(eq(cityRides.id, id), eq(cityRides.deleteCodeHash, deleteCodeHash)))
    .returning({ id: cityRides.id });
  return deleted.length > 0;
}

/** The newest rides since a day, without their points. */
export const listRideIds = async (db: Database, since: string, most: number): Promise<string[]> =>
  (
    await db
      .select({ id: cityRides.id })
      .from(cityRides)
      .where(gte(cityRides.day, since))
      .orderBy(desc(cityRides.day), desc(cityRides.id))
      .limit(most)
  ).map(({ id }) => id);

export const findRides = (db: Database, ids: string[]) =>
  db
    .select({
      id: cityRides.id,
      kind: cityRides.kind,
      line: cityRides.line,
      day: cityRides.day,
      startS: cityRides.startS,
      waitS: cityRides.waitS,
      points: cityRides.points,
    })
    .from(cityRides)
    .where(inArray(cityRides.id, ids));
