import type { Member, OrgKind, OrgMembership, OrgUpdate, Role } from '@kitnidoor/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { memberships, organizations, users } from '../db/schema.ts';

const summaryColumns = {
  slug: organizations.slug,
  name: organizations.name,
  kind: organizations.kind,
  visibility: organizations.visibility,
};

/** Returns undefined if the slug is taken. */
export async function insertOrganization(
  db: Database,
  org: { slug: string; name: string; kind: OrgKind },
): Promise<string | undefined> {
  const [saved] = await db
    .insert(organizations)
    .values(org)
    .onConflictDoNothing()
    .returning({ id: organizations.id });
  return saved?.id;
}

export async function findOrganization(db: Database, slug: string) {
  const [org] = await db
    .select({ id: organizations.id, timeZone: organizations.timezone, ...summaryColumns })
    .from(organizations)
    .where(eq(organizations.slug, slug));
  return org;
}

export async function updateOrganization(db: Database, orgId: string, update: OrgUpdate) {
  const [org] = await db
    .update(organizations)
    .set(update)
    .where(eq(organizations.id, orgId))
    .returning(summaryColumns);
  return org;
}

/** Makes changes to the same workspace's members wait for each other. */
export async function lockOrganization(db: Database, orgId: string): Promise<void> {
  await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .for('update');
}

export async function findMembership(db: Database, slug: string, userId: string) {
  const [row] = await db
    .select({
      orgId: organizations.id,
      timeZone: organizations.timezone,
      ...summaryColumns,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(and(eq(organizations.slug, slug), eq(memberships.userId, userId)));
  return row;
}

export function listMemberships(db: Database, userId: string): Promise<OrgMembership[]> {
  return db
    .select({ ...summaryColumns, role: memberships.role })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(organizations.name), asc(organizations.id));
}

/** Returns false if the person is a member already. */
export async function insertMembership(
  db: Database,
  orgId: string,
  userId: string,
  role: Role,
): Promise<boolean> {
  const saved = await db
    .insert(memberships)
    .values({ orgId, userId, role })
    .onConflictDoNothing()
    .returning({ userId: memberships.userId });
  return saved.length > 0;
}

export function listMembers(
  db: Database,
  orgId: string,
  page: { limit: number; offset: number },
): Promise<Member[]> {
  return db
    .select({ userId: users.id, name: users.name, email: users.email, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, orgId))
    .orderBy(asc(users.name), asc(users.id))
    .limit(page.limit)
    .offset(page.offset);
}

const isMember = (orgId: string, userId: string) =>
  and(eq(memberships.orgId, orgId), eq(memberships.userId, userId));

export async function findMemberRole(
  db: Database,
  orgId: string,
  userId: string,
): Promise<Role | undefined> {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(isMember(orgId, userId));
  return row?.role;
}

export async function countOwners(db: Database, orgId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(memberships)
    .where(and(eq(memberships.orgId, orgId), eq(memberships.role, 'owner')));
  return row?.total ?? 0;
}

export async function updateMemberRole(db: Database, orgId: string, userId: string, role: Role) {
  await db.update(memberships).set({ role }).where(isMember(orgId, userId));
}

export async function deleteMember(db: Database, orgId: string, userId: string): Promise<void> {
  await db.delete(memberships).where(isMember(orgId, userId));
}
