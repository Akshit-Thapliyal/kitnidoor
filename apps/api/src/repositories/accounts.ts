import { and, eq, gt, lte } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { sessions, users } from '../db/schema.ts';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

const userColumns = { id: users.id, name: users.name, email: users.email };

/** Returns undefined if the email already has an account. */
export async function insertUser(
  db: Database,
  user: { name: string; email: string; passwordHash: string },
): Promise<SessionUser | undefined> {
  const [saved] = await db.insert(users).values(user).onConflictDoNothing().returning(userColumns);
  return saved;
}

export async function findUserByEmail(db: Database, email: string) {
  const [user] = await db
    .select({ ...userColumns, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email));
  return user;
}

export async function updatePassword(db: Database, userId: string, passwordHash: string) {
  await db.update(users).set({ passwordHash }).where(eq(users.id, userId));
}

export async function insertSession(
  db: Database,
  session: { tokenHash: string; userId: string; expiresAt: Date },
): Promise<void> {
  // Signing in is a good moment to clear this person's expired sessions, so none pile up.
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, session.userId), lte(sessions.expiresAt, new Date())));
  await db.insert(sessions).values(session);
}

export async function findSessionUser(
  db: Database,
  tokenHash: string,
  now: Date,
): Promise<SessionUser | undefined> {
  const [user] = await db
    .select(userColumns)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)));
  return user;
}

export async function deleteSession(db: Database, tokenHash: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function deleteUserSessions(db: Database, userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
