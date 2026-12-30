import type { Role } from '@kitnidoor/shared';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { oneTimeLinks, organizations } from '../db/schema.ts';

type NewLinkRow = { tokenHash: string; expiresAt: Date } & (
  | { purpose: 'invite'; orgId: string; role: Role; lineIds: string[] }
  | { purpose: 'reset'; orgId: string | null; userId: string }
  | { purpose: 'device'; orgId: string; userId: string }
);

export async function insertLink(db: Database, link: NewLinkRow): Promise<void> {
  await db.insert(oneTimeLinks).values(link);
}

const isUsable = (tokenHash: string, now: Date) =>
  and(
    eq(oneTimeLinks.tokenHash, tokenHash),
    isNull(oneTimeLinks.usedAt),
    gt(oneTimeLinks.expiresAt, now),
  );

export async function findUsableLink(db: Database, tokenHash: string, now: Date) {
  const [link] = await db
    .select({
      purpose: oneTimeLinks.purpose,
      role: oneTimeLinks.role,
      orgName: organizations.name,
    })
    .from(oneTimeLinks)
    .leftJoin(organizations, eq(organizations.id, oneTimeLinks.orgId))
    .where(isUsable(tokenHash, now));
  return link;
}

/** Finds and uses the link in one step, so two people cannot both use it. */
export async function consumeLink(
  db: Database,
  purpose: 'invite' | 'reset' | 'device',
  tokenHash: string,
  now: Date,
) {
  const [link] = await db
    .update(oneTimeLinks)
    .set({ usedAt: now })
    .where(and(isUsable(tokenHash, now), eq(oneTimeLinks.purpose, purpose)))
    .returning({
      orgId: oneTimeLinks.orgId,
      role: oneTimeLinks.role,
      userId: oneTimeLinks.userId,
      lineIds: oneTimeLinks.lineIds,
    });
  return link;
}

export async function deleteResetLinks(db: Database, userId: string): Promise<void> {
  await db
    .delete(oneTimeLinks)
    .where(and(eq(oneTimeLinks.purpose, 'reset'), eq(oneTimeLinks.userId, userId)));
}
