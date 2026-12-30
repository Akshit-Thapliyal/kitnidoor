import { randomUUID } from 'node:crypto';
import { ROLES, type Role } from '@kitnidoor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMember,
  Browser,
  newWorkspace,
  linkPhone,
  publishRoute,
  startTrip,
  testDraft,
  testPoint,
  type Workspace,
} from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

interface Ids {
  userId: string;
  parentId: string;
  vehicleId: string;
  tripId: string;
  deviceId: string;
  lineId: string;
  draftId: string;
  publishedId: string;
}
interface Call {
  body?: () => object;
  /** True if the address names a record, which must stay hidden from other workspaces. */
  hasRecord?: true;
  /** Which kind of route or person the call needs, if not the usual one. */
  needs?: 'published' | 'parent';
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
  'GET /api/orgs/:slug/members/:userId/route-access': { hasRecord: true, needs: 'parent' },
  'PUT /api/orgs/:slug/members/:userId/route-access': {
    body: () => ({ lineIds: [] }),
    hasRecord: true,
    needs: 'parent',
  },
  'GET /api/orgs/:slug/vehicles': {},
  'POST /api/orgs/:slug/vehicles': { body: () => ({ label: `Bus ${randomUUID()}` }) },
  'PATCH /api/orgs/:slug/vehicles/:vehicleId': {
    body: () => ({ label: 'Bus 5' }),
    hasRecord: true,
  },
  'GET /api/orgs/:slug/routes': {},
  'POST /api/orgs/:slug/routes': {
    body: () => ({ name: 'New', code: 'N1', color: '#0b6e4f' }),
  },
  'POST /api/orgs/:slug/routes/sample': {},
  'GET /api/orgs/:slug/routes/:routeId': { hasRecord: true },
  'PUT /api/orgs/:slug/routes/:routeId': { body: testDraft, hasRecord: true },
  'POST /api/orgs/:slug/routes/:routeId/publish': { hasRecord: true },
  'DELETE /api/orgs/:slug/routes/:routeId': { hasRecord: true },
  'POST /api/orgs/:slug/routes/:routeId/new-version': { hasRecord: true, needs: 'published' },
  'POST /api/orgs/:slug/routes/:routeId/retire': { hasRecord: true, needs: 'published' },
  'GET /api/orgs/:slug/driver': {},
  'GET /api/orgs/:slug/trips': {},
  'POST /api/orgs/:slug/trips': {
    body: () => ({ lineId: ids.lineId, vehicleId: ids.vehicleId, plannedStartAt: null }),
    hasRecord: true,
  },
  'GET /api/orgs/:slug/trips/:tripId': { hasRecord: true },
  'POST /api/orgs/:slug/trips/:tripId/points': {
    body: () => ({ points: [testPoint()] }),
    hasRecord: true,
  },
  'POST /api/orgs/:slug/trips/:tripId/native-point': {
    body: () => ({ latitude: 28.6, longitude: 77.2, accuracy: 5, time: Date.now() }),
    hasRecord: true,
  },
  'POST /api/orgs/:slug/trips/:tripId/end': { hasRecord: true },
  'GET /api/orgs/:slug/live': {},
  'POST /api/orgs/:slug/devices/code': {},
  'GET /api/orgs/:slug/devices': {},
  'DELETE /api/orgs/:slug/devices/:deviceId': { hasRecord: true },
};

let context: TestContext;
let ours: Workspace;
let theirs: Workspace;
let ids: Ids;
const byRole = new Map<Role, Browser>();

beforeAll(async () => {
  context = await startTestApp();
  [ours, theirs] = await Promise.all([newWorkspace(context), newWorkspace(context)]);
  const member = await addMember(context, ours, 'driver');
  const published = await publishRoute(ours);
  const parent = await addMember(context, ours, 'parent', [published.lineId]);
  const vehicle = await ours.owner.post(`/api/orgs/${ours.slug}/vehicles`, { label: 'Bus 4' });
  const draft = await ours.owner.post(`/api/orgs/${ours.slug}/routes`, {
    name: 'Draft',
    code: 'D1',
    color: '#0b6e4f',
  });
  const draftId = draft.json<{ id: string }>().id;
  await ours.owner.call('PUT', `/api/orgs/${ours.slug}/routes/${draftId}`, testDraft());
  ids = {
    userId: member.userId,
    parentId: parent.userId,
    vehicleId: vehicle.json<{ id: string }>().id,
    lineId: published.lineId,
    publishedId: published.id,
    draftId,
    tripId: (await startTrip(ours, published.lineId)).tripId,
    deviceId: (await linkPhone(context, ours, ours.owner)).deviceId,
  };
  for (const role of ROLES) byRole.set(role, (await addMember(context, ours, role)).browser);
});
afterAll(() => context.close());

const endpoints = () =>
  context.app.orgEndpoints.map(({ method, url, allow }) => ({
    name: `${method} ${url}`,
    method: method,
    allow,
    address: (slug: string) => {
      const needs = CALLS[`${method} ${url}`]?.needs;
      return url
        .replace(':slug', slug)
        .replace(':userId', needs === 'parent' ? ids.parentId : ids.userId)
        .replace(':vehicleId', ids.vehicleId)
        .replace(':tripId', ids.tripId)
        .replace(':deviceId', ids.deviceId)
        .replace(':routeId', needs === 'published' ? ids.publishedId : ids.draftId);
    },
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
    // Some calls use up the record, so those come last.
    const order = ['GET', 'PUT', 'PATCH', 'POST', 'DELETE'];
    // A driver has one trip at a time, so the running one must end before the next can start.
    const usesUp = (url: string) =>
      ['/end', '/trips', '/publish', '/retire'].findIndex((ending) => url.endsWith(ending));
    const draftAgain = async () => {
      // Publishing ends the draft, and the call that deletes a draft needs one.
      const draft = await ours.owner.post(`/api/orgs/${ours.slug}/routes`, {
        name: 'Another',
        code: 'D2',
        color: '#0b6e4f',
      });
      ids.draftId = draft.json<{ id: string }>().id;
    };
    const ordered = endpoints().sort(
      (a, b) =>
        order.indexOf(a.method) - order.indexOf(b.method) || usesUp(a.name) - usesUp(b.name),
    );
    for (const { name, method, address, call } of ordered) {
      if (name === 'DELETE /api/orgs/:slug/routes/:routeId') await draftAgain();
      const response = await ours.owner.call(method, address(ours.slug), call?.body?.());
      expect(response.statusCode, name).toBeLessThan(300);
    }
  });
});

describe('rider pages', () => {
  const home = (slug: string) => `/api/rider/${slug}`;
  const route = (slug: string, id: string) => `/api/rider/${slug}/routes/${id}`;
  let shared: string;
  let other: string;
  beforeAll(async () => {
    shared = (await publishRoute(ours)).lineId;
    other = (await publishRoute(ours)).lineId;
  });

  it('hides a private workspace from visitors and other owners', async () => {
    for (const browser of [new Browser(context), theirs.owner]) {
      expect((await browser.get(home(ours.slug))).statusCode).toBe(404);
      expect((await browser.get(route(ours.slug, shared))).statusCode).toBe(404);
    }
  });

  it('shows a parent only the routes they were given, until that changes', async () => {
    const { browser, userId } = await addMember(context, ours, 'parent', [shared]);
    const visible = async () =>
      (await browser.get(home(ours.slug)))
        .json<{ routes: { id: string }[] }>()
        .routes.map((entry) => entry.id);
    expect(await visible()).toEqual([shared]);
    expect((await browser.get(route(ours.slug, shared))).statusCode).toBe(200);
    expect((await browser.get(route(ours.slug, other))).statusCode).toBe(404);

    const access = `/api/orgs/${ours.slug}/members/${userId}/route-access`;
    await ours.owner.call('PUT', access, { lineIds: [other] });
    expect(await visible()).toEqual([other]);
    expect((await browser.get(route(ours.slug, shared))).statusCode).toBe(404);
  });

  it('never gives a parent another workspace’s route', async () => {
    const theirRoute = (await publishRoute(theirs)).lineId;
    const invite = await ours.owner.post(`/api/orgs/${ours.slug}/invites`, {
      role: 'parent',
      lineIds: [theirRoute],
    });
    expect(invite.statusCode).toBe(404);
  });

  it('opens to everyone once public, but only for its own routes', async () => {
    await ours.owner.call('PATCH', `/api/orgs/${ours.slug}`, { visibility: 'public' });
    await theirs.owner.call('PATCH', `/api/orgs/${theirs.slug}`, { visibility: 'public' });
    const visitor = new Browser(context);
    expect((await visitor.get(route(ours.slug, shared))).statusCode).toBe(200);
    expect((await visitor.get(route(theirs.slug, shared))).statusCode).toBe(404);
  });
});
