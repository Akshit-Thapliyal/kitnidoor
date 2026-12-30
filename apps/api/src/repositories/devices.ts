import { and, asc, eq, isNull, lt, or } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { driverDevices, organizations, users } from '../db/schema.ts';

export async function insertDevice(
  db: Database,
  device: { orgId: string; userId: string; tokenHash: string; label: string },
): Promise<void> {
  await db.insert(driverDevices).values(device);
}

export async function findDevice(db: Database, tokenHash: string) {
  const [device] = await db
    .select({
      id: driverDevices.id,
      orgId: driverDevices.orgId,
      userId: driverDevices.userId,
      slug: organizations.slug,
    })
    .from(driverDevices)
    .innerJoin(organizations, eq(organizations.id, driverDevices.orgId))
    .where(eq(driverDevices.tokenHash, tokenHash));
  return device;
}

/** Notes that a phone was used, at most once a minute to save writes. */
export async function touchDevice(db: Database, id: string, now: Date): Promise<void> {
  const aMinuteAgo = new Date(now.getTime() - 60_000);
  await db
    .update(driverDevices)
    .set({ lastSeenAt: now })
    .where(
      and(
        eq(driverDevices.id, id),
        or(isNull(driverDevices.lastSeenAt), lt(driverDevices.lastSeenAt, aMinuteAgo)),
      ),
    );
}

export async function listDevices(db: Database, orgId: string) {
  return db
    .select({
      id: driverDevices.id,
      label: driverDevices.label,
      driver: users.name,
      lastSeenAt: driverDevices.lastSeenAt,
    })
    .from(driverDevices)
    .innerJoin(users, eq(users.id, driverDevices.userId))
    .where(eq(driverDevices.orgId, orgId))
    .orderBy(asc(users.name), asc(driverDevices.id));
}

/** Returns false if there is no such phone in this workspace. */
export async function deleteDevice(db: Database, orgId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(driverDevices)
    .where(and(eq(driverDevices.orgId, orgId), eq(driverDevices.id, id)))
    .returning({ id: driverDevices.id });
  return deleted.length > 0;
}
