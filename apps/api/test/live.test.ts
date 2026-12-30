import { randomUUID } from 'node:crypto';
import { routeDetailSchema, type NewPosition } from '@kitnidoor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertRoute } from '../src/repositories/routes.ts';
import { DRIVER_TOKEN, startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let routeId: string;

beforeAll(async () => {
  context = await startTestApp();
  routeId = await insertRoute(context.db, {
    name: 'Test route',
    code: 'T1',
    color: '#123456',
    path: [
      [77.2, 28.6],
      [77.21, 28.6],
      [77.22, 28.6],
    ],
    stops: [
      { name: 'First', location: [77.2, 28.6] },
      { name: 'Middle', location: [77.21, 28.6] },
      { name: 'Last', location: [77.22, 28.6] },
    ],
  });
});
afterAll(() => context.close());

const position = (changes: Partial<NewPosition> = {}): NewPosition => ({
  id: randomUUID(),
  location: [77.205, 28.6],
  accuracyM: 8,
  recordedAt: new Date().toISOString(),
  ...changes,
});

const send = (payload: unknown, options: { token?: string; route?: string } = {}) =>
  context.app.inject({
    method: 'POST',
    url: `/api/routes/${options.route ?? routeId}/positions`,
    headers: { authorization: `Bearer ${options.token ?? DRIVER_TOKEN}` },
    payload: payload as object,
  });

const readRoute = async () => {
  const response = await context.app.inject(`/api/routes/${routeId}`);
  expect(response.statusCode).toBe(200);
  return routeDetailSchema.parse(response.json());
};

describe('reading a route', () => {
  it('returns the line, its length and the stops in order', async () => {
    const route = await readRoute();
    expect(route.path).toHaveLength(3);
    // 0.02 degrees of longitude at latitude 28.6 is 111,320 m x cos(28.6) x 0.02 = about 1,955 m.
    expect(route.lengthM).toBeGreaterThan(1940);
    expect(route.lengthM).toBeLessThan(1970);
    expect(route.stops.map((stop) => stop.name)).toEqual(['First', 'Middle', 'Last']);
    expect(route.stops[1]?.distanceM).toBeCloseTo(route.lengthM / 2, 0);
    expect(route.latestPosition).toBeNull();
  });

  it('returns 404 for an unknown route and 400 for a malformed id', async () => {
    expect((await context.app.inject(`/api/routes/${randomUUID()}`)).statusCode).toBe(404);
    expect((await context.app.inject('/api/routes/not-an-id')).statusCode).toBe(400);
  });
});

describe('sending a position', () => {
  it('rejects a missing or wrong token without storing anything', async () => {
    for (const token of ['', 'wrong-token-of-any-length']) {
      const response = await send(position(), { token });
      expect(response.statusCode).toBe(401);
    }
    expect((await readRoute()).latestPosition).toBeNull();
  });

  it('is then returned as the latest position', async () => {
    const sent = position();
    expect((await send(sent)).json()).toEqual({ accepted: true });
    const { latestPosition } = await readRoute();
    expect(latestPosition?.location).toEqual(sent.location);
    expect(latestPosition?.recordedAt).toBe(sent.recordedAt);
    expect(latestPosition?.ageS).toBeLessThan(5);
  });

  it('stores the same point once when it is sent twice', async () => {
    const sent = position();
    await send(sent);
    expect((await send(sent)).json()).toEqual({ accepted: false, reason: 'duplicate' });
  });

  it('keeps the newest point when an older one arrives late', async () => {
    const newest = position({ location: [77.215, 28.6] });
    await send(newest);
    await send(position({ recordedAt: new Date(Date.now() - 30_000).toISOString() }));
    expect((await readRoute()).latestPosition?.location).toEqual(newest.location);
  });

  it('ignores a point with poor accuracy', async () => {
    expect((await send(position({ accuracyM: 500 }))).json()).toEqual({
      accepted: false,
      reason: 'low_accuracy',
    });
  });

  it.each([
    ['latitude out of range', { location: [77, 95] }],
    ['longitude out of range', { location: [200, 28] }],
    ['text as a coordinate', { location: ['77', 28] }],
    ['negative accuracy', { accuracyM: -1 }],
    ['a date that is not a date', { recordedAt: 'yesterday' }],
    ['an unknown field', { driverName: 'x' }],
  ])('rejects %s', async (_name, change) => {
    const response = await send({ ...position(), ...change });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('rejects a point from the future', async () => {
    const recordedAt = new Date(Date.now() + 10 * 60_000).toISOString();
    expect((await send(position({ recordedAt }))).json()).toMatchObject({
      error: { code: 'clock_ahead' },
    });
  });

  it('returns 404 for an unknown route', async () => {
    expect((await send(position(), { route: randomUUID() })).statusCode).toBe(404);
  });
});

describe('the server itself', () => {
  it('reports health', async () => {
    const response = await context.app.inject('/health');
    expect(response.json()).toEqual({ status: 'ok' });
    expect((await context.app.inject('/health/live')).statusCode).toBe(200);
  });

  it('answers broken JSON and unknown addresses in the standard error format', async () => {
    const broken = await context.app.inject({
      method: 'POST',
      url: `/api/routes/${routeId}/positions`,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${DRIVER_TOKEN}` },
      payload: '{ nope',
    });
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toMatchObject({ error: { code: 'bad_request' } });
    const missing = await context.app.inject('/api/nothing');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});
