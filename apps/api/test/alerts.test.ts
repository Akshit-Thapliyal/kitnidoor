import {
  tripDetailSchema,
  type LiveOrg,
  type NewPosition,
  type PushMessage,
  type RouteDetail,
} from '@kitnidoor/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pushAlerts, pushSent, trips } from '../src/db/schema.ts';
import { tidyUp } from '../src/services/housekeeping.ts';
import { LiveHub } from '../src/services/hub.ts';
import type { PushSender } from '../src/services/push.ts';
import { checkTrips } from '../src/services/watch.ts';
import {
  addMember,
  Browser,
  newWorkspace,
  publishRoute,
  startTrip,
  testPoint,
  type Workspace,
} from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let workspace: Workspace;
let visitor: Browser;
let lineId: string;
let tripId: string;
let sent: { endpoint: string; message: PushMessage }[];
let answer: 'sent' | 'gone';
let failing: string | null;
const hub = new LiveHub(() => undefined);
const push: PushSender = {
  publicKey: () => Promise.resolve('key'),
  send: ({ endpoint }, message) => {
    if (endpoint === failing) return Promise.reject(new Error('A push service answered 500'));
    sent.push({ endpoint, message });
    return Promise.resolve(answer);
  },
};

const org = (path: string) => `/api/orgs/${workspace.slug}${path}`;
const line = (path = '') => `/api/rider/${workspace.slug}/routes/${lineId}${path}`;
const check = async (now = new Date()) => {
  const problems: unknown[] = [];
  await checkTrips(context.db, hub, push, now, (error) => problems.push(error));
  expect(problems).toEqual([]);
};
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000);
const send = async (...points: NewPosition[]) => {
  const response = await workspace.owner.post(org(`/trips/${tripId}/points`), { points });
  expect(response.statusCode).toBe(200);
};
const openKinds = async () => {
  const { trips: rows } = (await workspace.owner.get(org('/live'))).json<LiveOrg>();
  return rows.find(({ id }) => id === tripId)?.incidents.map(({ kind }) => kind);
};

let nextBrowser = 0;
const newEndpoint = () => `https://fcm.googleapis.com/fcm/send/${(nextBrowser += 1)}`;
const alertFor = (stopId: string, changes: object = {}, endpoint = newEndpoint()) => ({
  stopId,
  walkS: 120,
  language: 'en',
  subscription: { endpoint, p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) },
  ...changes,
});
const stopIds = async () =>
  (await workspace.owner.get(line())).json<RouteDetail>().stops.map(({ id }) => id);
/** Asks for an alert at the last stop, which is 360 s from the first by the timetable. */
async function subscribe(browser = visitor, changes: object = {}, endpoint = newEndpoint()) {
  const last = (await stopIds()).at(-1) ?? '';
  const response = await browser.call('PUT', line('/alert'), alertFor(last, changes, endpoint));
  expect(response.statusCode).toBe(204);
  return endpoint;
}

beforeAll(async () => {
  context = await startTestApp();
});
afterAll(async () => {
  hub.close();
  await context.close();
});
beforeEach(async () => {
  workspace = await newWorkspace(context);
  await workspace.owner.call('PATCH', org(''), { visibility: 'public' });
  visitor = new Browser(context);
  ({ lineId } = await publishRoute(workspace));
  ({ tripId } = await startTrip(workspace, lineId));
  sent = [];
  answer = 'sent';
  failing = null;
});

describe('incidents', () => {
  it('open once, show to dispatchers, and close when the bus is heard again', async () => {
    await send(testPoint(300));
    await check();
    expect(await openKinds()).toEqual([]);
    await check(inSeconds(130));
    await check(inSeconds(145));
    expect(await openKinds()).toEqual(['silent']);
    await send(testPoint(320));
    await check();
    expect(await openKinds()).toEqual([]);
    const trip = tripDetailSchema.parse(
      (await workspace.owner.get(org(`/trips/${tripId}`))).json(),
    );
    expect(trip.incidents).toHaveLength(1);
    expect(trip.incidents[0]).toMatchObject({ kind: 'silent' });
    expect(trip.incidents[0]?.closedAt).not.toBeNull();
  });

  it('show a stalled bus, until it moves on', async () => {
    await send(testPoint(700));
    const [row] = await context.db.select().from(trips).where(eq(trips.id, tripId));
    if (!row) throw new Error('The trip is missing');
    // As if it had been there for 5 minutes already.
    const still = { distanceM: 690, sinceMs: Date.now() - 300_000 };
    await context.db
      .update(trips)
      .set({ progress: { ...row.progress, still } })
      .where(eq(trips.id, tripId));
    await check();
    expect(await openKinds()).toEqual(['stalled']);
    await send(testPoint(780, { recordedAt: inSeconds(5).toISOString() }));
    await check(inSeconds(5));
    expect(await openKinds()).toEqual([]);
  });

  it('close together with the trip', async () => {
    await check(inSeconds(130));
    expect(await openKinds()).toEqual(['silent']);
    await workspace.owner.post(org(`/trips/${tripId}/end`));
    await check();
    const trip = tripDetailSchema.parse(
      (await workspace.owner.get(org(`/trips/${tripId}`))).json(),
    );
    expect(trip.incidents[0]?.closedAt).toBe(trip.endedAt);
  });

  it('notice a bus that is late by the timetable', async () => {
    await context.db
      .update(trips)
      .set({ plannedStartAt: inSeconds(-900) })
      .where(eq(trips.id, tripId));
    await send(testPoint(300));
    await check();
    expect(await openKinds()).toEqual(['late']);
  });
});

describe('alerts', () => {
  it('tell a visitor once when to leave', async () => {
    const endpoint = await subscribe();
    await send(testPoint(0, { recordedAt: inSeconds(-55).toISOString() }));
    await check();
    expect(sent).toEqual([]);
    // About 230 s away, and it takes 2 minutes to walk to the stop.
    await send(testPoint(700));
    await check();
    await check();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ endpoint, message: { title: 'T1: Time to leave' } });
    expect(sent[0]?.message.body).toMatch(/about [234] minutes/);
  });

  it('stay quiet about the buses after the one to leave for, for 3 hours', async () => {
    await subscribe();
    await send(testPoint(1200));
    await check();
    expect(sent).toHaveLength(1);
    await workspace.owner.post(org(`/trips/${tripId}/end`));
    ({ tripId } = await startTrip(workspace, lineId));
    await send(testPoint(1200));
    await check();
    expect(sent).toHaveLength(1);
    await context.db.update(pushSent).set({ sentAt: inSeconds(-4 * 3600) });
    await check();
    expect(sent).toHaveLength(2);
  });

  it('reach everyone else when one push service fails', async () => {
    failing = await subscribe();
    const endpoint = await subscribe();
    await send(testPoint(1200));
    const problems: unknown[] = [];
    await checkTrips(context.db, hub, push, new Date(), (error) => problems.push(error));
    expect(problems).toHaveLength(1);
    expect(sent.map((message) => message.endpoint)).toEqual([endpoint]);
  });

  it('end after 30 days', async () => {
    const old = await subscribe();
    const recent = await subscribe();
    const change = (endpoint: string, days: number) =>
      context.db
        .update(pushAlerts)
        .set({ createdAt: inSeconds(-days * 86_400) })
        .where(eq(pushAlerts.endpoint, endpoint));
    await change(old, 31);
    await change(recent, 29);
    await tidyUp(context.db, hub, new Date());
    const left = await context.db.select().from(pushAlerts);
    const endpoints = left.map(({ endpoint }) => endpoint);
    expect(endpoints).toContain(recent);
    expect(endpoints).not.toContain(old);
  });

  it('do not send anyone running for a bus that they cannot reach', async () => {
    await subscribe(visitor, { walkS: 1800 });
    await send(testPoint(700));
    await check();
    expect(sent).toEqual([]);
  });

  it('are quiet once the bus has passed the stop', async () => {
    const [first = ''] = await stopIds();
    await visitor.call('PUT', line('/alert'), alertFor(first));
    await send(testPoint(700));
    await check();
    expect(sent).toEqual([]);
  });

  it('show no route or stop of a private workspace, in either language', async () => {
    await workspace.owner.call('PATCH', org(''), { visibility: 'private' });
    const { browser } = await addMember(context, workspace, 'parent', [lineId]);
    await subscribe(browser, { language: 'hi' });
    await send(testPoint(1200));
    await check();
    expect(sent).toHaveLength(1);
    const { title, body } = sent[0]?.message ?? {};
    expect(title).toBe('निकलने का समय हो गया');
    expect(`${title} ${body}`).not.toMatch(/T1|Test route|Last/);
  });

  it('stop at once when a parent loses the route', async () => {
    await workspace.owner.call('PATCH', org(''), { visibility: 'private' });
    const { browser, userId } = await addMember(context, workspace, 'parent', [lineId]);
    const endpoint = await subscribe(browser);
    expect((await workspace.owner.call('DELETE', org(`/members/${userId}`))).statusCode).toBe(204);
    await send(testPoint(1200));
    await check();
    expect(sent).toEqual([]);
    expect(
      await context.db.select().from(pushAlerts).where(eq(pushAlerts.endpoint, endpoint)),
    ).toEqual([]);
  });

  it('mention each kind of problem once', async () => {
    await context.db
      .update(trips)
      .set({ plannedStartAt: inSeconds(-900) })
      .where(eq(trips.id, tripId));
    await subscribe();
    await send(testPoint(100));
    await check();
    await check();
    expect(sent.map(({ message }) => message.body)).toEqual(['It is running late.']);
  });

  it('mention a bus that has left its road, except to people whose stop it has passed', async () => {
    const [first = ''] = await stopIds();
    await context.db
      .update(trips)
      .set({ startedAt: inSeconds(-200) })
      .where(eq(trips.id, tripId));
    await send(testPoint(300, { recordedAt: inSeconds(-100).toISOString() }));
    await subscribe();
    await subscribe(new Browser(context), { stopId: first });
    const away = (seconds: number) =>
      testPoint(0, {
        location: [78.006, 30.303],
        recordedAt: inSeconds(-seconds).toISOString(),
      });
    await send(away(70), away(2));
    await check();
    await check();
    expect(await openKinds()).toEqual(['off_route']);
    expect(sent.map(({ message }) => message.body)).toEqual(['It has left its usual road.']);
  });

  it('are deleted when the browser has taken its permission back, or by its owner', async () => {
    const endpoint = await subscribe();
    const stored = () =>
      context.db.select().from(pushAlerts).where(eq(pushAlerts.endpoint, endpoint));
    answer = 'gone';
    await send(testPoint(1200));
    await check();
    expect(await stored()).toEqual([]);
    await subscribe(visitor, {}, endpoint);
    await subscribe(visitor, { walkS: 600 }, endpoint);
    expect(await stored()).toMatchObject([{ walkS: 600 }]);
    expect((await visitor.call('DELETE', line('/alert'), { endpoint })).statusCode).toBe(204);
    expect(await stored()).toEqual([]);
  });

  it.each([
    'http://fcm.googleapis.com/x',
    'https://localhost/x',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com.evil.test/x',
    'https://fcm.googleapis.com:8080/x',
    'https://user@fcm.googleapis.com/x',
  ])('refuse to call %s', async (endpoint) => {
    const [stop = ''] = await stopIds();
    const response = await visitor.call('PUT', line('/alert'), alertFor(stop, {}, endpoint));
    expect(response.statusCode).toBe(400);
  });

  it('look missing for stops of other routes and for private workspaces', async () => {
    const [stop = ''] = await stopIds();
    const other = alertFor('9d1f3f4e-7c0b-4a55-9b0e-3a4d3f1b7a01');
    expect((await visitor.call('PUT', line('/alert'), other)).statusCode).toBe(404);
    await workspace.owner.call('PATCH', org(''), { visibility: 'private' });
    expect((await visitor.call('PUT', line('/alert'), alertFor(stop))).statusCode).toBe(404);
  });

  it('use one key pair that stays the same', async () => {
    const read = async () => {
      const response = await visitor.get('/api/push-key');
      expect(response.json()).toHaveProperty('publicKey');
      return response.json<{ publicKey: string }>();
    };
    const { publicKey } = await read();
    expect(publicKey).toMatch(/^[\w-]{87}$/);
    expect(await read()).toEqual({ publicKey });
  });
});
