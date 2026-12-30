import { randomBytes } from 'node:crypto';
import {
  isDemo,
  type Login,
  type Me,
  type NewOrg,
  type NewUser,
  type Signup,
} from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { findUserByEmail, insertUser, type SessionUser } from '../repositories/accounts.ts';
import {
  insertMembership,
  insertOrganization,
  listMemberships,
} from '../repositories/organizations.ts';
import { hashPassword, verifyNothing, verifyPassword } from '../security/passwords.ts';

const MAX_WORKSPACES_OWNED = 5;

export async function createUser(db: Database, input: NewUser): Promise<SessionUser> {
  const passwordHash = await hashPassword(input.password);
  const user = await insertUser(db, { name: input.name, email: input.email, passwordHash });
  if (!user) {
    throw new AppError(409, 'email_taken', 'This email already has an account. Log in instead.');
  }
  return user;
}

function slugFor(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return slug || 'workspace'; // For example, a name written only in Hindi.
}

/** Must run inside a transaction: a workspace without an owner could never be managed. */
async function createOwnedOrg(db: Database, ownerId: string, { orgName, kind }: NewOrg) {
  const base = slugFor(orgName);
  // The demo has fixed addresses, which a real workspace must not take.
  let slug = isDemo(base) ? `${base}-${randomBytes(3).toString('hex')}` : base;
  let orgId = await insertOrganization(db, { slug, name: orgName, kind });
  while (!orgId) {
    slug = `${base}-${randomBytes(3).toString('hex')}`;
    orgId = await insertOrganization(db, { slug, name: orgName, kind });
  }
  await insertMembership(db, orgId, ownerId, 'owner');
  return slug;
}

export function signUp(db: Database, { orgName, kind, ...account }: Signup): Promise<SessionUser> {
  return db.transaction(async (tx) => {
    const user = await createUser(tx, account);
    await createOwnedOrg(tx, user.id, { orgName, kind });
    return user;
  });
}

export async function addWorkspace(db: Database, userId: string, input: NewOrg) {
  const owned = (await listMemberships(db, userId)).filter((org) => org.role === 'owner');
  if (owned.length >= MAX_WORKSPACES_OWNED) {
    throw new AppError(409, 'too_many_workspaces', 'You already own the most workspaces allowed.');
  }
  return { slug: await db.transaction((tx) => createOwnedOrg(tx, userId, input)) };
}

export async function checkLogin(db: Database, { email, password }: Login): Promise<SessionUser> {
  const user = await findUserByEmail(db, email);
  if (!user) await verifyNothing(password);
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new AppError(401, 'wrong_login', 'The email or password is wrong.');
  }
  return { id: user.id, name: user.name, email: user.email };
}

export async function describeMe(db: Database, user: SessionUser | undefined): Promise<Me> {
  return user ? { user, orgs: await listMemberships(db, user.id) } : { user: null, orgs: [] };
}
