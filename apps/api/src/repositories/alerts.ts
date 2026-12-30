import { and, count, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { pushAlerts, pushKeys, pushSent } from '../db/schema.ts';

export type AlertRow = typeof pushAlerts.$inferSelect;
type SentKind = (typeof pushSent.$inferInsert)['kind'];

/** Two servers that start together keep the pair of whichever was first. */
export async function findOrCreatePushKeys(
  db: Database,
  create: () => { publicKey: string; privateKey: string },
) {
  const read = () => db.select().from(pushKeys).where(eq(pushKeys.id, 1));
  const [known] = await read();
  if (known) return known;
  await db
    .insert(pushKeys)
    .values({ id: 1, ...create() })
    .onConflictDoNothing();
  const [saved] = await read();
  if (!saved) throw new Error('The push keys were not saved');
  return saved;
}

/** Saves an alert, or changes the one that this browser has for this route. */
export async function saveAlert(db: Database, alert: typeof pushAlerts.$inferInsert) {
  const { orgId, stopId, userId = null, p256dh, auth, walkS, language } = alert;
  await db
    .insert(pushAlerts)
    .values(alert)
    .onConflictDoUpdate({
      target: [pushAlerts.endpoint, pushAlerts.lineId],
      set: { orgId, stopId, userId, p256dh, auth, walkS, language, createdAt: new Date() },
    });
}

export async function countOtherAlerts(db: Database, endpoint: string, lineId: string) {
  const [row] = await db
    .select({ total: count() })
    .from(pushAlerts)
    .where(and(eq(pushAlerts.endpoint, endpoint), ne(pushAlerts.lineId, lineId)));
  return row?.total ?? 0;
}

export const listAlerts = (db: Database, orgId: string, lineId: string) =>
  db
    .select()
    .from(pushAlerts)
    .where(and(eq(pushAlerts.orgId, orgId), eq(pushAlerts.lineId, lineId)));

/** Removes the alert for one route, or every alert of a browser that is gone. */
export async function deleteAlerts(db: Database, endpoint: string, lineId?: string) {
  await db
    .delete(pushAlerts)
    .where(
      and(eq(pushAlerts.endpoint, endpoint), lineId ? eq(pushAlerts.lineId, lineId) : undefined),
    );
}

/** The messages of these alerts since a time, for any bus. */
export async function listSent(db: Database, alertIds: string[], since: Date) {
  if (alertIds.length === 0) return [];
  return db
    .select()
    .from(pushSent)
    .where(and(inArray(pushSent.alertId, alertIds), gte(pushSent.sentAt, since)));
}

export async function deleteAlertsBefore(db: Database, before: Date) {
  await db.delete(pushAlerts).where(lt(pushAlerts.createdAt, before));
}

/** True only the first time, so the caller may send. */
export async function claimMessage(
  db: Database,
  alertId: string,
  tripId: string,
  kind: SentKind,
  sentAt: Date,
): Promise<boolean> {
  const rows = await db
    .insert(pushSent)
    .values({ alertId, tripId, kind, sentAt })
    .onConflictDoNothing()
    .returning({ kind: pushSent.kind });
  return rows.length > 0;
}
