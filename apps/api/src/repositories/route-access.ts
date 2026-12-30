import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { routeAccess } from '../db/schema.ts';

const isParent = (orgId: string, userId: string) =>
  and(eq(routeAccess.orgId, orgId), eq(routeAccess.userId, userId));

export async function listAccess(db: Database, orgId: string, userId: string): Promise<string[]> {
  const rows = await db
    .select({ lineId: routeAccess.lineId })
    .from(routeAccess)
    .where(isParent(orgId, userId));
  return rows.map((row) => row.lineId);
}

/** Must run inside a transaction. */
export async function replaceAccess(
  db: Database,
  orgId: string,
  userId: string,
  lineIds: string[],
): Promise<void> {
  await db.delete(routeAccess).where(isParent(orgId, userId));
  if (lineIds.length === 0) return;
  await db.insert(routeAccess).values(lineIds.map((lineId) => ({ orgId, userId, lineId })));
}
