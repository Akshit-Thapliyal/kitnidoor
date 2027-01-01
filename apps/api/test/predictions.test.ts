import { newTrip } from '@kitnidoor/eta';
import { liveLineSchema, type RouteDraft } from '@kitnidoor/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { routes, stopEvents, trips } from '../src/db/schema.ts';
import { forgetModels } from '../src/services/predictions.ts';
import {
  borrowForNextRoute,
  openRoadSource,
  type RoadSource,
} from '../src/services/road-speeds.ts';
import {
  findUserId,
  newWorkspace,
  publishRoute,
  startTrip,
  testDraft,
  testPoint,
  type Workspace,
} from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
let context: TestContext;
let workspace: Workspace;

beforeAll(async () => {
  context = await startTestApp();
  workspace = await newWorkspace(context);
});
afterAll(() => context.close());

const org = (path: string) => `/api/orgs/${workspace.slug}${path}`;

/** Starts a trip with the bus at the first stop, and returns what riders see. */
async function driveFromStart(lineId: string) {
  const { tripId, vehicleId } = await startTrip(workspace, lineId);
  const sent = await workspace.owner.post(org(`/trips/${tripId}/points`), {
    points: [testPoint()],
  });
  expect(sent.statusCode).toBe(200);
  const response = await workspace.owner.get(`/api/rider/${workspace.slug}/routes/${lineId}/live`);
  const [trip] = liveLineSchema.parse(response.json()).trips;
  expect((await workspace.owner.post(org(`/trips/${tripId}/end`))).statusCode).toBe(204);
  return { vehicleId, basis: trip?.basis, toMiddleS: trip?.arrivals.at(-2)?.etaS };
}

/** Finished trips at this time last week that needed 60 s for each piece of road. */
async function addPastTrips(routeId: string, vehicleId: string, count: number, gapS = 5) {
  const me = (await workspace.owner.get('/api/auth/me')).json<{ user: { email: string } }>();
  const driverId = await findUserId(workspace, me.user.email);
  const [route] = await context.db.select().from(routes).where(eq(routes.id, routeId));
  const orgId = route?.orgId ?? '';
  const startedAt = new Date(Date.now() - WEEK_MS);
  const after = (seconds: number) => new Date(startedAt.getTime() + seconds * 1000);
  const rows = await context.db
    .insert(trips)
    .values(
      Array.from({ length: count }, () => ({
        orgId,
        routeId,
        vehicleId,
        driverId,
        startedAt,
        serviceDate: startedAt.toISOString().slice(0, 10),
        endedAt: after(200),
        endReason: 'driver' as const,
        lastHeardAt: after(200),
        progress: newTrip(),
      })),
    )
    .returning({ id: trips.id });
  await context.db.insert(stopEvents).values(
    rows.flatMap(({ id: tripId }) => [
      { tripId, seq: 0, kind: 'departed' as const, at: after(0), gapS },
      { tripId, seq: 1, kind: 'arrived' as const, at: after(60), gapS },
      { tripId, seq: 1, kind: 'departed' as const, at: after(80), gapS },
      { tripId, seq: 2, kind: 'arrived' as const, at: after(140), gapS },
    ]),
  );
}

/** Edits the published route and publishes it again, as the editor does. */
async function publishAgain(routeId: string, draft: RouteDraft) {
  const { id } = (await workspace.owner.post(org(`/routes/${routeId}/new-version`))).json<{
    id: string;
  }>();
  expect((await workspace.owner.call('PUT', org(`/routes/${id}`), draft)).statusCode).toBe(204);
  expect((await workspace.owner.post(org(`/routes/${id}/publish`))).statusCode).toBe(204);
}

it('learns from finished trips, and keeps that until the road changes', async () => {
  const { id, lineId } = await publishRoute(workspace);
  // The timetable gives 180 s to the middle stop.
  const before = await driveFromStart(lineId);
  expect(before.basis).toEqual({ method: 'distance', tripCount: 0 });
  expect(before.toMiddleS).toBeGreaterThan(170);

  await addPastTrips(id, before.vehicleId, 10);
  forgetModels(lineId);
  // It already uses them, but does not call itself reliable yet.
  const learned = await driveFromStart(lineId);
  expect(learned.basis).toEqual({ method: 'distance', tripCount: 10 });
  // Ten trips count ten times as much as the fallback: 71 s, then 61 s for this time of day.
  expect(learned.toMiddleS).toBeGreaterThan(57);
  expect(learned.toMiddleS).toBeLessThan(73);

  await addPastTrips(id, before.vehicleId, 10);
  const newTimetable = testDraft({ departures: [{ weekdays: [1], localTime: '08:00' }] });
  await publishAgain(id, newTimetable);
  expect((await driveFromStart(lineId)).basis).toEqual({ method: 'history', tripCount: 20 });
});

it('starts again when the road itself changes', async () => {
  const { id, lineId } = await publishRoute(workspace);
  const { vehicleId } = await driveFromStart(lineId);
  await addPastTrips(id, vehicleId, 10);
  const detour: RouteDraft['path'] = [
    [78.0, 30.3],
    [78.005, 30.301],
    [78.01, 30.3],
    [78.02, 30.3],
  ];
  await publishAgain(id, testDraft({ path: detour }));
  expect((await driveFromStart(lineId)).basis).toEqual({ method: 'distance', tripCount: 0 });
});

it('does not learn from times that were guessed across a long gap', async () => {
  const { id, lineId } = await publishRoute(workspace);
  const { vehicleId } = await driveFromStart(lineId);
  await addPastTrips(id, vehicleId, 10, 300);
  forgetModels(lineId);
  expect((await driveFromStart(lineId)).basis?.tripCount).toBe(0);
});

it('borrows road speeds for a new route, once, and stays with distance elsewhere', async () => {
  const borrowForAll = async (source: RoadSource) => {
    let count = 0;
    while (await borrowForNextRoute(context.db, source, new Date())) count += 1;
    return count;
  };
  const near = await publishRoute(workspace);
  await driveFromStart(near.lineId);
  const road = {
    path: [
      [77.99, 30.3],
      [78.03, 30.3],
    ] as [number, number][],
    kmhByHour: Array.from({ length: 24 }, () => 36),
  };
  const source: RoadSource = {
    linksAt: () => Promise.resolve({ city: 'testcity', links: [road] }),
  };
  expect(await borrowForAll(source)).toBeGreaterThan(0);
  expect(await borrowForAll(source)).toBe(0);
  const borrowed = await driveFromStart(near.lineId);
  expect(borrowed.basis).toEqual({ method: 'roads', tripCount: 0 });
  // 962 m at 36 km/h.
  expect(borrowed.toMiddleS).toBeGreaterThan(93);
  expect(borrowed.toMiddleS).toBeLessThan(100);

  const far = await publishRoute(workspace);
  expect(await borrowForAll({ linksAt: () => Promise.resolve(null) })).toBe(1);
  expect((await driveFromStart(far.lineId)).basis?.method).toBe('distance');
});

it('asks the road service only for a whole city, and only if it covers the place', async () => {
  const asked: string[] = [];
  const hours = Array.from({ length: 24 }, () => null);
  const source = openRoadSource((path) => {
    asked.push(path);
    return Promise.resolve(
      path === '/cities'
        ? { cities: [{ id: 'testcity', bbox: [77.9, 30.2, 78.02, 30.31], speeds: true }] }
        : {
            features: [
              {
                geometry: {
                  coordinates: [
                    [78.0, 30.3],
                    [78.01, 30.3],
                  ],
                },
                properties: { typical_kmph_by_hour: hours },
              },
            ],
          },
    );
  });
  expect(await source.linksAt([78.03, 30.32])).toBeNull();
  expect(asked).toEqual(['/cities']);
  expect(await source.linksAt([78.0, 30.3])).toMatchObject({
    city: 'testcity',
    links: [{ kmhByHour: hours }],
  });
  expect(asked.at(-1)).toMatch(/^\/testcity\/speeds\?/);
  expect(asked.join()).not.toContain('78.0');
  await expect(
    openRoadSource(() => Promise.resolve({ oops: 1 })).linksAt([77, 28]),
  ).rejects.toThrow();
});
