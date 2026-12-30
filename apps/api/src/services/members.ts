import type { LinkInfo, MemberPage, NewLink, NewUser, Role } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { deleteUserSessions, updatePassword, type SessionUser } from '../repositories/accounts.ts';
import {
  consumeLink,
  deleteResetLinks,
  findUsableLink,
  insertLink,
} from '../repositories/links.ts';
import {
  countOwners,
  deleteMember,
  findMemberRole,
  insertMembership,
  listMembers,
  listMemberships,
  lockOrganization,
  updateMemberRole,
} from '../repositories/organizations.ts';
import { listAccess, replaceAccess } from '../repositories/route-access.ts';
import { filterLines } from '../repositories/routes.ts';
import { hashPassword } from '../security/passwords.ts';
import { hashToken, newToken } from '../security/tokens.ts';
import { createUser } from './accounts.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;

const badLink = () =>
  new AppError(
    410,
    'link_expired',
    'This link has expired or was already used. Ask for a new one.',
  );

export async function getMemberPage(
  db: Database,
  orgId: string,
  page: number,
): Promise<MemberPage> {
  // One extra row shows whether there is a next page without a second query.
  const rows = await listMembers(db, orgId, {
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  return { members: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}

/** Runs a change to one member, refusing it if the workspace would lose its last owner. */
function changeMember(
  db: Database,
  orgId: string,
  userId: string,
  keepsOwner: boolean,
  change: (tx: Database) => Promise<void>,
): Promise<void> {
  return db.transaction(async (tx) => {
    // Without the lock, two owners removing each other at the same moment would both succeed.
    await lockOrganization(tx, orgId);
    const role = await findMemberRole(tx, orgId, userId);
    if (!role) throw notFound('This member');
    if (role === 'owner' && !keepsOwner && (await countOwners(tx, orgId)) === 1) {
      throw new AppError(409, 'last_owner', 'Make someone else an owner first.');
    }
    await change(tx);
  });
}

export const setMemberRole = (db: Database, orgId: string, userId: string, role: Role) =>
  changeMember(db, orgId, userId, role === 'owner', async (tx) => {
    await updateMemberRole(tx, orgId, userId, role);
    // Someone who becomes a parent again must be given routes again.
    if (role !== 'parent') await replaceAccess(tx, orgId, userId, []);
  });

export const removeMember = (db: Database, orgId: string, userId: string) =>
  changeMember(db, orgId, userId, false, async (tx) => {
    await deleteMember(tx, orgId, userId);
    await deleteUserSessions(tx, userId);
  });

/** Routes are named only for parents, and only routes that this workspace has published. */
async function checkLines(db: Database, orgId: string, lineIds: string[]): Promise<string[]> {
  const known = await filterLines(db, orgId, lineIds);
  if (known.length < new Set(lineIds).size) throw notFound('One of these routes');
  return known;
}

export async function createInvite(
  db: Database,
  orgId: string,
  role: Role,
  lineIds: string[],
): Promise<NewLink> {
  if (role === 'parent' && lineIds.length === 0) {
    throw new AppError(400, 'choose_routes', 'Choose at least one route for this person.');
  }
  if (role !== 'parent' && lineIds.length > 0) {
    throw new AppError(400, 'routes_not_used', 'Only parents and riders are given routes.');
  }
  const known = await checkLines(db, orgId, lineIds);
  const token = newToken();
  const expiresAt = new Date(Date.now() + 7 * DAY_MS);
  await insertLink(db, {
    purpose: 'invite',
    tokenHash: hashToken(token),
    orgId,
    role,
    lineIds: known,
    expiresAt,
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

async function requireParent(db: Database, orgId: string, userId: string): Promise<void> {
  const role = await findMemberRole(db, orgId, userId);
  if (!role) throw notFound('This member');
  if (role !== 'parent') {
    throw new AppError(409, 'not_a_parent', 'This person already sees every route.');
  }
}

export async function getParentRoutes(db: Database, orgId: string, userId: string) {
  await requireParent(db, orgId, userId);
  return { lineIds: await listAccess(db, orgId, userId) };
}

export function setParentRoutes(
  db: Database,
  orgId: string,
  userId: string,
  lineIds: string[],
): Promise<void> {
  return db.transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    await requireParent(tx, orgId, userId);
    await replaceAccess(tx, orgId, userId, await checkLines(tx, orgId, lineIds));
  });
}

/** `orgId` is null only for the owner recovery command. */
export async function issueResetLink(
  db: Database,
  orgId: string | null,
  userId: string,
): Promise<NewLink> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + DAY_MS);
  await db.transaction(async (tx) => {
    await deleteResetLinks(tx, userId);
    await insertLink(tx, {
      purpose: 'reset',
      tokenHash: hashToken(token),
      orgId,
      userId,
      expiresAt,
    });
  });
  return { token, expiresAt: expiresAt.toISOString() };
}

/**
 * Whoever holds a reset link controls the account. If the person also belongs to another workspace,
 * this owner could use it to get in there, so it is refused.
 */
async function belongsOnlyTo(db: Database, orgId: string, userId: string): Promise<boolean> {
  const role = await findMemberRole(db, orgId, userId);
  return role !== undefined && (await listMemberships(db, userId)).length === 1;
}

export async function createResetLink(
  db: Database,
  orgId: string,
  userId: string,
): Promise<NewLink> {
  if (!(await findMemberRole(db, orgId, userId))) throw notFound('This member');
  if (!(await belongsOnlyTo(db, orgId, userId))) {
    throw new AppError(
      409,
      'in_other_workspace',
      'This person also belongs to another workspace, so you cannot reset their password.',
    );
  }
  return issueResetLink(db, orgId, userId);
}

export async function describeLink(db: Database, token: string, now: Date): Promise<LinkInfo> {
  const link = await findUsableLink(db, hashToken(token), now);
  if (link?.purpose === 'reset') return { purpose: 'reset' };
  if (!link?.role || !link.orgName) throw badLink();
  return { purpose: 'invite', orgName: link.orgName, role: link.role };
}

/** If any step fails, the whole transaction is undone and the link can be used again. */
export function acceptInvite(
  db: Database,
  token: string,
  joining: SessionUser | NewUser,
  now: Date,
): Promise<SessionUser> {
  return db.transaction(async (tx) => {
    const link = await consumeLink(tx, 'invite', hashToken(token), now);
    if (!link?.orgId || !link.role) throw badLink();
    const user = 'id' in joining ? joining : await createUser(tx, joining);
    if (!(await insertMembership(tx, link.orgId, user.id, link.role))) {
      throw new AppError(409, 'already_member', 'You are already in this workspace.');
    }
    if (link.role === 'parent') await replaceAccess(tx, link.orgId, user.id, link.lineIds);
    return user;
  });
}

export async function resetPassword(
  db: Database,
  token: string,
  password: string,
  now: Date,
): Promise<void> {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const link = await consumeLink(tx, 'reset', hashToken(token), now);
    if (!link?.userId) throw badLink();
    // Checked again here: the person may have joined another workspace since the link was made.
    if (link.orgId && !(await belongsOnlyTo(tx, link.orgId, link.userId))) throw badLink();
    await updatePassword(tx, link.userId, passwordHash);
    await deleteUserSessions(tx, link.userId);
  });
}
