import { and, eq } from 'drizzle-orm';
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
