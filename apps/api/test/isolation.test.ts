import { randomUUID } from 'node:crypto';
import { ROLES, type Role } from '@kitnidoor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, Browser, newWorkspace, type Workspace } from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

interface Ids {
  userId: string;
  routeId: string;
}
interface Call {
  body?: () => object;
  /** True if the address names a record, which must stay hidden from other workspaces. */
  hasRecord?: true;
}

/** One valid call for every workspace endpoint. A new endpoint without a line here fails the test. */
const CALLS: Record<string, Call> = {
  'GET /api/orgs/:slug': {},
  'PATCH /api/orgs/:slug': { body: () => ({ name: 'Renamed' }) },
  'GET /api/orgs/:slug/members': {},
  'POST /api/orgs/:slug/invites': { body: () => ({ role: 'driver' }) },
  'PATCH /api/orgs/:slug/members/:userId': { body: () => ({ role: 'viewer' }), hasRecord: true },
  'DELETE /api/orgs/:slug/members/:userId': { hasRecord: true },
  'POST /api/orgs/:slug/members/:userId/reset-link': { hasRecord: true },
  'POST /api/orgs/:slug/routes/sample': {},
  'POST /api/orgs/:slug/routes/:routeId/positions': {
    body: () => ({
      id: randomUUID(),
      location: [77.23, 28.65],
      accuracyM: 5,
      recordedAt: new Date().toISOString(),
    }),
    hasRecord: true,
  },
};

let context: TestContext;
let ours: Workspace;
let theirs: Workspace;
let ids: Ids;
const byRole = new Map<Role, Browser>();

beforeAll(async () => {
  context = await startTestApp();
  [ours, theirs] = await Promise.all([newWorkspace(context), newWorkspace(context)]);
  const sample = await ours.owner.post(`/api/orgs/${ours.slug}/routes/sample`);
  const member = await addMember(context, ours, 'driver');
  ids = { userId: member.userId, routeId: sample.json<{ id: string }>().id };
  for (const role of ROLES) byRole.set(role, (await addMember(context, ours, role)).browser);
});
afterAll(() => context.close());

const endpoints = () =>
  context.app.orgEndpoints.map(({ method, url, allow }) => ({
    name: `${method} ${url}`,
    method: method,
    allow,
    address: (slug: string) =>
      url.replace(':slug', slug).replace(':userId', ids.userId).replace(':routeId', ids.routeId),
    call: CALLS[`${method} ${url}`],
  }));

describe('every workspace endpoint', () => {
  it('is in the table above', () => {
    expect(
      endpoints()
        .map((endpoint) => endpoint.name)
        .sort(),
    ).toEqual(Object.keys(CALLS).sort());
  });

  it('asks a visitor to log in, whether or not the workspace exists', async () => {
    const visitor = new Browser(context);
    for (const { name, method, address, call } of endpoints()) {
      for (const slug of [ours.slug, 'no-such-workspace']) {
        const response = await visitor.call(method, address(slug), call?.body?.());
        expect(response.statusCode, name).toBe(401);
      }
    }
  });

  it('looks missing to the owner of another workspace', async () => {
    for (const { name, method, address, call } of endpoints()) {
      const real = await theirs.owner.call(method, address(ours.slug), call?.body?.());
      const missing = await theirs.owner.call(method, address('no-such-one'), call?.body?.());
      expect(real.statusCode, name).toBe(404);
      expect(real.json(), name).toEqual(missing.json());
    }
  });

  it("does not reach another workspace's record through the caller's own workspace", async () => {
    for (const { name, method, address, call } of endpoints()) {
      if (!call?.hasRecord) continue;
      const response = await theirs.owner.call(method, address(theirs.slug), call.body?.());
      expect(response.statusCode, name).toBe(404);
    }
  });

  it('refuses each role that is not allowed', async () => {
    let refused = 0;
    for (const { name, method, address, allow, call } of endpoints()) {
      for (const role of ROLES.filter((candidate) => !allow.includes(candidate))) {
        const response = await byRole.get(role)?.call(method, address(ours.slug), call?.body?.());
        expect(response?.statusCode, `${name} as ${role}`).toBe(403);
        refused += 1;
      }
    }
    expect(refused).toBeGreaterThan(20);
  });

  it('works for the roles that are allowed', async () => {
    // Deleting comes last, because the other calls need the member.
    const ordered = endpoints().sort(
      (a, b) => Number(a.method === 'DELETE') - Number(b.method === 'DELETE'),
    );
    for (const { name, method, address, call } of ordered) {
      const response = await ours.owner.call(method, address(ours.slug), call?.body?.());
      expect(response.statusCode, name).toBeLessThan(300);
    }
  });
});

describe('rider pages', () => {
  const home = (slug: string) => `/api/rider/${slug}`;
  const route = (slug: string, id: string) => `/api/rider/${slug}/routes/${id}`;

  it('hides a private workspace from visitors and other owners', async () => {
    for (const browser of [new Browser(context), theirs.owner]) {
      expect((await browser.get(home(ours.slug))).statusCode).toBe(404);
      expect((await browser.get(route(ours.slug, ids.routeId))).statusCode).toBe(404);
    }
  });

  it('shows a parent no route that they were not given', async () => {
    const parent = byRole.get('parent');
    expect((await parent?.get(home(ours.slug)))?.json()).toMatchObject({ routes: [] });
    expect((await parent?.get(route(ours.slug, ids.routeId)))?.statusCode).toBe(404);
  });

  it('opens to everyone once public, but only for its own routes', async () => {
    await ours.owner.call('PATCH', `/api/orgs/${ours.slug}/`, { visibility: 'public' });
    await theirs.owner.call('PATCH', `/api/orgs/${theirs.slug}/`, { visibility: 'public' });
    const visitor = new Browser(context);
    expect((await visitor.get(route(ours.slug, ids.routeId))).statusCode).toBe(200);
    expect((await visitor.get(route(theirs.slug, ids.routeId))).statusCode).toBe(404);
  });
});
