import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  liveLineSchema,
  liveOrgSchema,
  tripDetailSchema,
  type DriverHome,
  type LiveLine,
  type NewPosition,
} from '@kitnidoor/shared';
import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { positionPings, stopEvents, trips } from '../src/db/schema.ts';
import { LiveHub } from '../src/services/hub.ts';
import { tidyUp } from '../src/services/housekeeping.ts';
import {
  addMember,
  Browser,
  linkPhone,
  newWorkspace,
  publishRoute,
  startTrip,
  testDraft,
  testPoint,
  type Workspace,
} from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let workspace: Workspace;
let driver: Browser;
let driverId: string;
let lineId: string;
let tripId: string;
let label: string;

const org = (path: string) => `/api/orgs/${workspace.slug}${path}`;
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const send = (points: NewPosition[], from: Browser = driver) =>
  from.post(org(`/trips/${tripId}/points`), { points });
const readLive = async (from = workspace.owner) =>
  liveLineSchema.parse(
    (await from.get(`/api/rider/${workspace.slug}/routes/${lineId}/live`)).json(),
  );
/** Pretends the trip began earlier, so that a test can send a longer drive. */
const startedAgo = (seconds: number) =>
  context.db
    .update(trips)
    .set({ startedAt: new Date(Date.now() - seconds * 1000) })
    .where(eq(trips.id, tripId));

beforeAll(async () => {
  context = await startTestApp();
  workspace = await newWorkspace(context);
});
afterAll(() => context.close());
beforeEach(async () => {
  ({ browser: driver, userId: driverId } = await addMember(context, workspace, 'driver'));
  ({ lineId } = await publishRoute(workspace));
  ({ tripId, label } = await startTrip(workspace, lineId, driver));
});

describe('starting and ending', () => {
  const start = (vehicleId: string, plannedStartAt: string | null = null, from = driver) =>
    from.post(org('/trips'), { lineId, vehicleId, plannedStartAt });
  const newVehicle = async () =>
    (await workspace.owner.post(org('/vehicles'), { label: `Bus ${randomUUID()}` })).json<{
      id: string;
    }>().id;

  it('gives a driver and a vehicle one trip at a time', async () => {
    const other = await newVehicle();
    expect((await start(other)).json()).toMatchObject({ error: { code: 'already_driving' } });
    const { browser } = await addMember(context, workspace, 'driver');
    const answers = await Promise.all([
      start(other, null, browser),
      start(other, null, workspace.owner),
    ]);
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([201, 409]);
    await browser.post(org(`/trips/${answers[0].json<{ id: string }>().id}/end`));
    await workspace.owner.post(org(`/trips/${answers[1].json<{ id: string }>().id}/end`));
  });

  it('can be ended twice, by its driver or a dispatcher, but by no other driver', async () => {
    const { browser: other } = await addMember(context, workspace, 'driver');
    expect((await other.post(org(`/trips/${tripId}/end`))).statusCode).toBe(404);
    expect((await driver.post(org(`/trips/${tripId}/end`))).statusCode).toBe(204);
    expect((await workspace.owner.post(org(`/trips/${tripId}/end`))).statusCode).toBe(204);
    const trip = (await workspace.owner.get(org(`/trips/${tripId}`))).json<object>();
    expect(trip).toMatchObject({ endReason: 'driver' });
    expect((await send([testPoint()])).json()).toMatchObject({ error: { code: 'trip_ended' } });
  });

  // Android labels every POST, also one without a body. Browsers do not.
  it.each(['application/x-www-form-urlencoded', 'application/json'])(
    'can be ended by a request that has the type %s and no body',
    async (type) => {
      const response = await context.app.inject({
        method: 'POST',
        url: org(`/trips/${tripId}/end`),
        headers: {
          cookie: driver.cookie,
          host: 'app.test',
          origin: 'http://app.test',
          'content-type': type,
          'content-length': '0',
        },
      });
      expect(response.statusCode).toBe(204);
    },
  );

  it('offers only departures around now', async () => {
    await driver.post(org(`/trips/${tripId}/end`));
    const everyHour = Array.from({ length: 24 }, (_, hour) => ({
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      localTime: `${String(hour).padStart(2, '0')}:00`,
    }));
    lineId = (await publishRoute(workspace, testDraft({ departures: everyHour }))).lineId;
    const home = (await driver.get(org('/driver'))).json<DriverHome>();
    const offered = home.routes.find((route) => route.lineId === lineId)?.departures ?? [];
    expect(offered.length).toBeGreaterThanOrEqual(4);
    expect(offered.length).toBeLessThanOrEqual(5);

    const vehicleId = await newVehicle();
    const inventedTime = await start(vehicleId, new Date(Date.now() + 1234).toISOString());
    expect(inventedTime.json()).toMatchObject({ error: { code: 'no_such_departure' } });
    const started = await start(vehicleId, offered[0]);
    expect(started.json()).toMatchObject({ plannedStartAt: offered[0] });
    const { activeTrip } = (await driver.get(org('/driver'))).json<DriverHome>();
    expect(activeTrip?.plannedStartAt).toBe(offered[0]);
  });
});

describe('sending points', () => {
  it('moves the bus, predicts the stops ahead and records the ones it passed', async () => {
    await startedAgo(200);
    const drive = [0, 300, 600, 900, 1200].map((metres, step) =>
      testPoint(metres, { recordedAt: secondsAgo(120 - step * 30) }),
    );
    expect((await send(drive)).json()).toEqual({ used: 5, isWeak: false });
    const [trip] = (await readLive()).trips;
    expect(trip?.distanceM).toBeCloseTo(1200, 0);
    expect(trip?.vehicle).toBe(label);
    expect(trip?.position?.headingDeg).toBeCloseTo(90, 0);
    // The timetable gives 1956 m in 360 s, so the last 756 m would take 139 s. This bus drove
    // nearly twice as fast, which counts up to the limit of 0.9: about 125 s.
    expect(trip?.arrivals).toHaveLength(1);
    expect(trip?.arrivals[0]?.etaS).toBeGreaterThan(120);
    expect(trip?.arrivals[0]?.etaS).toBeLessThan(130);
    expect(trip?.passed).toHaveLength(2);

    const detail = tripDetailSchema.parse(
      (await workspace.owner.get(org(`/trips/${tripId}`))).json(),
    );
    expect(detail.stops.map((stop) => Boolean(stop.arrivedAt))).toEqual([true, true, false]);
  });

  it('stores a batch once when it is sent twice, also at the same moment', async () => {
    const batch = [testPoint(0, { recordedAt: secondsAgo(5) }), testPoint(50)];
    const answers = await Promise.all([send(batch), send(batch)]);
    expect(answers.map((answer) => answer.json<{ used: number }>().used).sort()).toEqual([0, 2]);
    const stored = await context.db
      .select()
      .from(positionPings)
      .where(eq(positionPings.tripId, tripId));
    expect(stored).toHaveLength(2);
  });

  it('keeps the newest place when older points arrive late', async () => {
    await startedAgo(60);
    await send([testPoint(500)]);
    await send([testPoint(100, { recordedAt: secondsAgo(40) })]);
    expect((await readLive()).trips[0]?.distanceM).toBeCloseTo(500, 0);
  });

  it('works out the stops again when Android sent the newest point before the older ones', async () => {
    await startedAgo(300);
    const drive = [0, 200, 400, 600, 800, 1000, 1200].map((metres, step) =>
      testPoint(metres, { recordedAt: secondsAgo(200 - step * 30) }),
    );
    // The first and the last arrive by themselves. The rest was recorded without signal.
    await send(drive.slice(0, 1));
    await send(drive.slice(-1));
    expect((await send(drive.slice(1, -1))).json()).toMatchObject({ used: 5 });
    const gaps = await context.db.select().from(stopEvents).where(eq(stopEvents.tripId, tripId));
    expect(gaps.length).toBeGreaterThan(1);
    expect(Math.max(...gaps.map(({ gapS }) => gapS))).toBeLessThanOrEqual(31);
    const pings = await context.db
      .select()
      .from(positionPings)
      .where(eq(positionPings.tripId, tripId));
    expect(pings.map(({ rejectedReason }) => rejectedReason)).toEqual(drive.map(() => null));
  });

  it('says when every point was too inexact', async () => {
    const weak = await send([testPoint(0, { accuracyM: 500 })]);
    expect(weak.json()).toEqual({ used: 0, isWeak: true });
    expect((await readLive()).trips[0]?.position).toBeNull();
  });

  it('hides predictions off the route, and when the last point is old', async () => {
    await startedAgo(400);
    await send([testPoint(100, { recordedAt: secondsAgo(20) })]);
    expect((await readLive()).trips[0]?.arrivals.length).toBeGreaterThan(0);
    await send([testPoint(0, { location: [77.202, 28.602] })]);
    expect((await readLive()).trips[0]).toMatchObject({ isOffRoute: true, arrivals: [] });
  });

  it('does not store places from before the trip', async () => {
    await send([testPoint(100, { recordedAt: secondsAgo(600) })]);
    expect((await readLive()).trips[0]?.position).toBeNull();
  });

  it.each([
    ['latitude out of range', { location: [77, 95] }],
    ['text as a coordinate', { location: ['77', 28] }],
    ['negative accuracy', { accuracyM: -1 }],
    ['a date that is not a date', { recordedAt: 'yesterday' }],
    ['an unknown field', { driverName: 'x' }],
  ])('refuses %s', async (_name, change) => {
    const response = await driver.post(org(`/trips/${tripId}/points`), {
      points: [{ ...testPoint(), ...change }],
    });
    expect(response.statusCode).toBe(400);
  });

  it('refuses a point from the future, too many points, and another driver', async () => {
    const future = testPoint(0, { recordedAt: secondsAgo(-600) });
    expect((await send([future])).json()).toMatchObject({ error: { code: 'clock_ahead' } });
    expect((await send(Array.from({ length: 101 }, () => testPoint()))).statusCode).toBe(400);
    const { browser: other } = await addMember(context, workspace, 'driver');
    expect((await send([testPoint()], other)).statusCode).toBe(404);
  });
});

describe('forgotten trips and old places', () => {
  const hub = new LiveHub(() => undefined);
  afterAll(() => hub.close());
  const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);
  const readTrip = async () => (await workspace.owner.get(org(`/trips/${tripId}`))).json<object>();

  it('ends after 20 silent minutes, and goes on if the phone was only offline', async () => {
    await tidyUp(context.db, hub, inMinutes(19));
    expect(await readTrip()).toMatchObject({ endReason: null });
    await tidyUp(context.db, hub, inMinutes(21));
    expect(await readTrip()).toMatchObject({ endReason: 'silent' });
    expect((await send([testPoint(200)])).statusCode).toBe(200);
    expect(await readTrip()).toMatchObject({ endReason: null, endedAt: null });
  });

  it('goes on after 40 minutes without signal, although the oldest points come first', async () => {
    await context.db
      .update(trips)
      .set({
        startedAt: new Date(Date.now() - 50 * 60_000),
        lastHeardAt: new Date(Date.now() - 40 * 60_000),
        endedAt: new Date(Date.now() - 20 * 60_000),
        endReason: 'silent',
      })
      .where(eq(trips.id, tripId));
    expect((await send([testPoint(0, { recordedAt: secondsAgo(39 * 60) })])).statusCode).toBe(200);
    expect(await readTrip()).toMatchObject({ endReason: null, endedAt: null });
  });

  it('stays ended when the phone comes back after more than 2 hours', async () => {
    await context.db
      .update(trips)
      .set({
        startedAt: new Date(Date.now() - 200 * 60_000),
        lastHeardAt: new Date(Date.now() - 121 * 60_000),
        endedAt: new Date(Date.now() - 100 * 60_000),
        endReason: 'silent',
      })
      .where(eq(trips.id, tripId));
    expect((await send([testPoint(0)])).json()).toMatchObject({ error: { code: 'trip_ended' } });
  });

  it('forgets where a bus was after 14 days, but not when it reached its stops', async () => {
    await send([testPoint(0)]);
    await driver.post(org(`/trips/${tripId}/end`));
    await tidyUp(context.db, hub, inMinutes(15 * 24 * 60));
    const pings = await context.db
      .select()
      .from(positionPings)
      .where(eq(positionPings.tripId, tripId));
    expect(pings).toEqual([]);
    const [stored] = await context.db.select().from(trips).where(eq(trips.id, tripId));
    expect(stored?.progress.lastFix).toBeNull();
    const { stops } = tripDetailSchema.parse(await readTrip());
    expect(stops[0]?.arrivedAt).not.toBeNull();
  });
});

describe('live updates', () => {
  let server: string;
  beforeAll(async () => {
    server = await context.app.listen({ port: 0, host: '127.0.0.1' });
  });
  const headers = (browser: Browser, origin = 'http://app.test') => ({
    headers: { host: 'app.test', origin, cookie: browser.cookie },
  });
  const lineAddress = () => `/api/rider/${workspace.slug}/routes/${lineId}/live`;
  const sockets: WebSocket[] = [];
  const open = (address: string, browser: Browser, origin?: string) => {
    const socket = new WebSocket(server.replace('http', 'ws') + address, headers(browser, origin));
    sockets.push(socket);
    return socket;
  };
  /** Opens a socket that keeps every message, so none is missed between two waits. */
  async function watch(browser: Browser, address = lineAddress()) {
    const messages: unknown[] = [];
    let closedWith: number | null = null;
    const socket = open(address, browser);
    socket.on('message', (data: Buffer) => messages.push(JSON.parse(data.toString())));
    socket.on('close', (code) => {
      closedWith = code;
    });
    await once(socket, 'open');
    const until = <T>(find: () => T | null | undefined | false) =>
      expect.poll(find, { timeout: 2000, interval: 20 });
    return { socket, messages, until, closedWith: () => closedWith };
  }
  afterAll(() => sockets.forEach((socket) => socket.terminate()));

  it('sends the whole state at once, and again within 2 seconds of a new point', async () => {
    const { messages, until } = await watch(workspace.owner);
    // The start of the trip may still cause a second message with the same complete state. So the
    // state counts here, and not the number of messages.
    const latest = () => messages.at(-1) as LiveLine | undefined;
    await until(() => messages.length).toBeGreaterThan(0);
    expect(liveLineSchema.parse(messages[0]).trips[0]?.position).toBeNull();
    await send([testPoint(700)]);
    await until(() => latest()?.trips[0]?.distanceM).toBeCloseTo(700, 0);
    await driver.post(org(`/trips/${tripId}/end`));
    await until(latest).toEqual({ trips: [] });
  });

  it('never tells riders who is driving, but tells the dispatcher', async () => {
    await send([testPoint(300)]);
    const rider = await watch((await addMember(context, workspace, 'parent', [lineId])).browser);
    // The point above may still cause a second message with the same complete state.
    await rider.until(() => rider.messages.length).toBeGreaterThan(0);
    expect(JSON.stringify(rider.messages)).not.toMatch(/driver/i);
    const dispatcher = await watch(workspace.owner, org('/live'));
    await dispatcher.until(() => dispatcher.messages.length).toBeGreaterThan(0);
    const state = liveOrgSchema.parse(dispatcher.messages[0]);
    expect(state.trips.find((entry) => entry.id === tripId)?.trip.driver).toBe('Test driver');
  });

  it('refuses visitors, other routes, other workspaces and other websites', async () => {
    const { browser: parent } = await addMember(context, workspace, 'parent');
    const stranger = (await newWorkspace(context)).owner;
    for (const browser of [new Browser(context), parent, stranger]) {
      await expect(watch(browser)).rejects.toThrow('404');
    }
    await expect(watch(parent, org('/live'))).rejects.toThrow('403');
    await expect(
      once(open(lineAddress(), workspace.owner, 'https://evil.test'), 'open'),
    ).rejects.toThrow('403');
  });

  it('disconnects a parent at once when the route is taken away', async () => {
    const { browser, userId } = await addMember(context, workspace, 'parent', [lineId]);
    const parent = await watch(browser);
    const staying = await watch(workspace.owner);
    await workspace.owner.call('PUT', org(`/members/${userId}/route-access`), { lineIds: [] });
    await parent.until(parent.closedWith).toBe(1008);
    expect(staying.closedWith()).toBeNull();
  });

  it('disconnects a watcher that tries to send something', async () => {
    const { socket, until, closedWith } = await watch(workspace.owner);
    socket.send('hello');
    await until(closedWith).toBe(1008);
  });
});

describe("a driver's phone", () => {
  it('is linked with a code that works once, and can drive', async () => {
    const phone = await linkPhone(context, workspace, driver);
    expect(phone.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect((await phone.link(phone.code)).statusCode).toBe(410);
    const points = { points: [testPoint(100)] };
    const sent = await phone.call('POST', org(`/trips/${tripId}/points`), points);
    expect(sent.json()).toEqual({ used: 1, isWeak: false });
  });

  it('stores a point once when Android and the app both send it', async () => {
    const phone = await linkPhone(context, workspace, driver);
    const point = testPoint(100);
    const native = {
      latitude: point.location[1],
      longitude: point.location[0],
      accuracy: point.accuracyM,
      time: Date.parse(point.recordedAt),
      speed: 7,
      source: 'native',
    };
    const address = org(`/trips/${tripId}/native-point`);
    expect((await phone.call('POST', address, native)).json()).toMatchObject({ used: 1 });
    expect((await send([point])).json()).toMatchObject({ used: 0 });
    const broken = await phone.call('POST', address, { ...native, latitude: 95, time: Date.now() });
    expect(broken.statusCode).toBe(400);
    expect((await readLive()).trips[0]?.distanceM).toBeCloseTo(100, 0);
  });

  it('accepts a code typed in small letters without the dash', async () => {
    const { code } = (await driver.post(org('/devices/code'))).json<{ code: string }>();
    const { link } = await linkPhone(context, workspace, driver);
    expect((await link(code.toLowerCase().replace('-', ' '))).statusCode).toBe(201);
  });

  it('can do nothing else, and nothing in another workspace', async () => {
    const phone = await linkPhone(context, workspace, workspace.owner);
    expect((await phone.call('GET', org('/members'))).statusCode).toBe(403);
    expect((await phone.call('POST', org('/devices/code'))).statusCode).toBe(403);
    const other = await newWorkspace(context);
    expect((await phone.call('GET', `/api/orgs/${other.slug}/driver`)).statusCode).toBe(404);
  });

  it('stops working at once when it is revoked or its driver is removed', async () => {
    const first = await linkPhone(context, workspace, driver);
    const second = await linkPhone(context, workspace, driver);
    await workspace.owner.call('DELETE', org(`/devices/${first.deviceId}`));
    expect((await first.call('GET', org('/driver'))).statusCode).toBe(401);
    expect((await second.call('GET', org('/driver'))).statusCode).toBe(200);
    await workspace.owner.call('DELETE', org(`/members/${driverId}`));
    expect((await second.call('GET', org('/driver'))).statusCode).toBe(401);
  });
});
