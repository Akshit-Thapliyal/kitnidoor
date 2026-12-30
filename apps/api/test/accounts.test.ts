import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oneTimeLinks, organizations, sessions, users } from '../src/db/schema.ts';
import { issueResetLink } from '../src/services/members.ts';
import { hashToken } from '../src/security/tokens.ts';
import {
  addMember,
  Browser,
  findUserId,
  invite,
  newEmail,
  newWorkspace,
  PASSWORD,
} from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
beforeAll(async () => {
  context = await startTestApp();
});
afterAll(() => context.close());

const login = (browser: Browser, email: string, password = PASSWORD) =>
  browser.post('/api/auth/login', { email, password });
const isSignedIn = async (browser: Browser) =>
  (await browser.get('/api/auth/me')).json<{ user: unknown }>().user !== null;

describe('signing up and in', () => {
  it('makes the new person the owner of a private workspace', async () => {
    const { owner } = await newWorkspace(context);
    expect((await owner.get('/api/auth/me')).json()).toMatchObject({
      orgs: [{ role: 'owner', visibility: 'private' }],
    });
  });

  it('stores neither the password nor the session token', async () => {
    const { owner, ownerEmail } = await newWorkspace(context);
    const [user] = await context.db.select().from(users).where(eq(users.email, ownerEmail));
    expect(user?.passwordHash).toMatch(/^scrypt\$/);
    const token = owner.cookie.replace('session=', '');
    const stored = await context.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, user?.id ?? ''));
    expect(stored.map((row) => row.tokenHash)).toEqual([hashToken(token)]);
    expect(token).not.toBe(hashToken(token));
  });

  it('keeps the cookie away from scripts and other sites', async () => {
    const { ownerEmail } = await newWorkspace(context);
    const response = await login(new Browser(context), ownerEmail);
    expect(response.headers['set-cookie']).toMatch(/HttpOnly/);
    expect(response.headers['set-cookie']).toMatch(/SameSite=Lax/);
  });

  it('refuses a second account for the same email in another letter case, and adds nothing', async () => {
    const { ownerEmail } = await newWorkspace(context);
    const countOrgs = async () => (await context.db.select().from(organizations)).length;
    const before = await countOrgs();
    const response = await new Browser(context).post('/api/auth/signup', {
      name: 'Copy',
      email: ` ${ownerEmail.toUpperCase()} `,
      password: PASSWORD,
      orgName: 'Copy',
      kind: 'other',
    });
    expect(response.json()).toMatchObject({ error: { code: 'email_taken' } });
    expect(await countOrgs()).toBe(before);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { ownerEmail } = await newWorkspace(context);
    const wrong = await login(new Browser(context), ownerEmail, 'not the password');
    const unknown = await login(new Browser(context), newEmail());
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrong.json());
  });

  it('names the field that is wrong', async () => {
    const response = await new Browser(context).post('/api/auth/signup', {
      name: 'A',
      email: 'not-an-email',
      password: 'short',
      orgName: 'A',
      kind: 'other',
    });
    const { error } = response.json<{ error: { fields: object } }>();
    expect(Object.keys(error.fields).sort()).toEqual(['email', 'password']);
  });

  it('ends the session on the server at logout', async () => {
    const { owner } = await newWorkspace(context);
    const copiedCookie = owner.cookie;
    await owner.post('/api/auth/logout');
    owner.cookie = copiedCookie;
    expect(await isSignedIn(owner)).toBe(false);
  });

  it('ignores an expired session', async () => {
    const { owner } = await newWorkspace(context);
    await context.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.tokenHash, hashToken(owner.cookie.replace('session=', ''))));
    expect(await isSignedIn(owner)).toBe(false);
  });

  it('slows down password guessing', async () => {
    const guesser = new Browser(context);
    const email = newEmail();
    const codes: number[] = [];
    for (let i = 0; i < 11; i += 1) codes.push((await login(guesser, email)).statusCode);
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(codes[10]).toBe(429);
  });

  it('makes a readable address, also for a Hindi name', async () => {
    const { owner } = await newWorkspace(context);
    const hindi = await owner.post('/api/workspaces', { orgName: 'दिल्ली स्कूल', kind: 'school' });
    expect(hindi.json<{ slug: string }>().slug).toMatch(/^workspace/);
    const english = await owner.post('/api/workspaces', { orgName: ' DU: Café! ', kind: 'other' });
    expect(english.json<{ slug: string }>().slug).toMatch(/^du-cafe/);
  });
});

describe('requests from other websites', () => {
  it('are blocked when they would change something', async () => {
    const { owner, slug } = await newWorkspace(context);
    const send = (headers: Record<string, string>) =>
      owner.call('PATCH', `/api/orgs/${slug}/`, { name: 'Hacked' }, headers);
    expect((await send({ origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await send({ origin: 'null' })).statusCode).toBe(403);
    expect((await send({ origin: 'http://app.test' })).statusCode).toBe(200);
  });

  it('are blocked when a cookie arrives without an origin', async () => {
    const { owner } = await newWorkspace(context);
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: owner.cookie },
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('school workspaces', () => {
  it('cannot be made public through the app', async () => {
    const { owner, slug } = await newWorkspace(context, 'school');
    const response = await owner.call('PATCH', `/api/orgs/${slug}/`, { visibility: 'public' });
    expect(response.json()).toMatchObject({ error: { code: 'school_is_private' } });
  });

  it('cannot be made public even by a direct database change', async () => {
    const { slug } = await newWorkspace(context, 'school');
    await expect(
      context.db
        .update(organizations)
        .set({ visibility: 'public' })
        .where(eq(organizations.slug, slug)),
    ).rejects.toMatchObject({ cause: { code: '23514' } });
  });
});

describe('invites', () => {
  const account = () => ({ name: 'New person', email: newEmail(), password: PASSWORD });
  const accept = (token: string, browser = new Browser(context)) =>
    browser.post('/api/links/accept', { token, account: account() });

  it('say what they are for, then work once', async () => {
    const token = await invite(await newWorkspace(context), 'driver');
    const info = await new Browser(context).post('/api/links/inspect', { token });
    expect(info.json()).toEqual({ purpose: 'invite', orgName: 'Test Workspace', role: 'driver' });
    expect((await accept(token)).statusCode).toBe(200);
    expect((await accept(token)).statusCode).toBe(410);
  });

  it('let in only one of two people who use the same link together', async () => {
    const token = await invite(await newWorkspace(context), 'driver');
    const codes = (await Promise.all([accept(token), accept(token)])).map((r) => r.statusCode);
    expect(codes.sort()).toEqual([200, 410]);
  });

  it('expire', async () => {
    const token = await invite(await newWorkspace(context), 'driver');
    await context.db
      .update(oneTimeLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(oneTimeLinks.tokenHash, hashToken(token)));
    expect((await accept(token)).statusCode).toBe(410);
  });

  it('stay usable if joining failed', async () => {
    const workspace = await newWorkspace(context);
    const token = await invite(workspace, 'driver');
    const taken = await new Browser(context).post('/api/links/accept', {
      token,
      account: { ...account(), email: workspace.ownerEmail },
    });
    expect(taken.statusCode).toBe(409);
    expect((await accept(token)).statusCode).toBe(200);
  });

  it('add a signed-in person without a second account, and never change an existing role', async () => {
    const [first, second] = [await newWorkspace(context), await newWorkspace(context)];
    const join = async (role: 'driver' | 'viewer') =>
      second.owner.post('/api/links/accept', { token: await invite(first, role) });
    expect((await join('driver')).json()).toMatchObject({ orgs: { length: 2 } });
    expect((await join('viewer')).json()).toMatchObject({ error: { code: 'already_member' } });
  });

  it('need either an account or a session', async () => {
    const token = await invite(await newWorkspace(context), 'driver');
    expect((await new Browser(context).post('/api/links/accept', { token })).statusCode).toBe(401);
  });
});

describe('members', () => {
  it('lose access at once when removed', async () => {
    const workspace = await newWorkspace(context);
    const { browser, userId } = await addMember(context, workspace, 'dispatcher');
    await workspace.owner.call('DELETE', `/api/orgs/${workspace.slug}/members/${userId}`);
    expect(await isSignedIn(browser)).toBe(false);
  });

  it('get a new role at once', async () => {
    const workspace = await newWorkspace(context);
    const { browser, userId } = await addMember(context, workspace, 'dispatcher');
    const addRoute = () => browser.post(`/api/orgs/${workspace.slug}/routes/sample`);
    expect((await addRoute()).statusCode).toBe(201);
    await workspace.owner.call('PATCH', `/api/orgs/${workspace.slug}/members/${userId}`, {
      role: 'viewer',
    });
    expect((await addRoute()).statusCode).toBe(403);
  });

  it('always include an owner', async () => {
    const workspace = await newWorkspace(context);
    const address = `/api/orgs/${workspace.slug}/members/${await findUserId(workspace, workspace.ownerEmail)}`;
    const demote = await workspace.owner.call('PATCH', address, { role: 'viewer' });
    expect(demote.json()).toMatchObject({ error: { code: 'last_owner' } });
    expect((await workspace.owner.call('DELETE', address)).statusCode).toBe(409);
  });

  it('keep one owner when two owners remove each other at the same moment', async () => {
    const workspace = await newWorkspace(context);
    const firstId = await findUserId(workspace, workspace.ownerEmail);
    const second = await addMember(context, workspace, 'owner');
    const remove = (browser: Browser, userId: string) =>
      browser.call('DELETE', `/api/orgs/${workspace.slug}/members/${userId}`);
    const codes = await Promise.all([
      remove(workspace.owner, second.userId),
      remove(second.browser, firstId),
    ]);
    expect(codes.filter((response) => response.statusCode === 204)).toHaveLength(1);
  });

  it('are listed in pages of 50', async () => {
    const workspace = await newWorkspace(context);
    const list = async (page: number) =>
      (await workspace.owner.get(`/api/orgs/${workspace.slug}/members?page=${page}`)).json<{
        members: unknown[];
        hasMore: boolean;
      }>();
    expect(await list(1)).toMatchObject({ members: { length: 1 }, hasMore: false });
    expect(await list(2)).toEqual({ members: [], hasMore: false });
  });
});

describe('password reset', () => {
  const NEW_PASSWORD = 'another long password';
  const reset = (token: string) =>
    new Browser(context).post('/api/links/reset', { token, password: NEW_PASSWORD });

  it('works once, changes the password and ends old sessions', async () => {
    const workspace = await newWorkspace(context);
    const { browser, email, userId } = await addMember(context, workspace, 'driver');
    const link = await workspace.owner.post(
      `/api/orgs/${workspace.slug}/members/${userId}/reset-link`,
    );
    const { token } = link.json<{ token: string }>();
    expect((await reset(token)).statusCode).toBe(204);
    expect(await isSignedIn(browser)).toBe(false);
    expect((await login(new Browser(context), email)).statusCode).toBe(401);
    expect((await login(new Browser(context), email, NEW_PASSWORD)).statusCode).toBe(200);
    expect((await reset(token)).statusCode).toBe(410);
  });

  it('cannot be used to enter another workspace of the same person', async () => {
    const [ours, theirs] = [await newWorkspace(context), await newWorkspace(context)];
    const { browser, userId } = await addMember(context, ours, 'driver');
    const askForLink = () => ours.owner.post(`/api/orgs/${ours.slug}/members/${userId}/reset-link`);

    const early = (await askForLink()).json<{ token: string }>().token;
    await browser.post('/api/links/accept', { token: await invite(theirs, 'dispatcher') });
    expect((await askForLink()).json()).toMatchObject({ error: { code: 'in_other_workspace' } });
    expect((await reset(early)).statusCode).toBe(410);
  });

  it('cannot use an invite, and an invite cannot use a reset', async () => {
    const workspace = await newWorkspace(context);
    expect((await reset(await invite(workspace, 'driver'))).statusCode).toBe(410);
    const ownerId = await findUserId(workspace, workspace.ownerEmail);
    const { token } = await issueResetLink(context.db, null, ownerId);
    const accept = await new Browser(context).post('/api/links/accept', {
      token,
      account: { name: 'X', email: newEmail(), password: PASSWORD },
    });
    expect(accept.statusCode).toBe(410);
    // The refused attempt did not use it up. This is the owner recovery path.
    expect((await reset(token)).statusCode).toBe(204);
  });

  it('answers a made-up link politely', async () => {
    const response = await new Browser(context).post('/api/links/inspect', { token: randomUUID() });
    expect(response.json()).toMatchObject({ error: { code: 'link_expired' } });
  });
});
