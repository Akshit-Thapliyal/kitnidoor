import type { BatchResult, NewPosition } from '@kitnidoor/shared';
import { expect, it } from 'vitest';
import { ApiRequestError } from '../api.ts';
import { memoryPointStore } from './pointStore.ts';
import { PointSender } from './sender.ts';

const TRIP = 'trip-1';
const point = (id: string): NewPosition => ({
  id,
  location: [77.2, 28.6],
  accuracyM: 5,
  recordedAt: '2027-01-01T00:00:00.000Z',
});

/** A server that fails while `failure` is set, and remembers what arrived. */
async function setUp(count: number) {
  const store = memoryPointStore();
  for (let index = 0; index < count; index += 1) await store.add(TRIP, point(`p${index}`));
  const server = { failure: null as Error | null, refuse: '', batches: [] as [string, string[]][] };
  const send = (tripId: string, points: NewPosition[]): Promise<BatchResult> => {
    if (tripId === server.refuse) {
      return Promise.reject(new ApiRequestError(409, 'trip_ended', ''));
    }
    if (server.failure) return Promise.reject(server.failure);
    server.batches.push([tripId, points.map(({ id }) => id)]);
    return Promise.resolve({ used: points.length, isWeak: false });
  };
  return { store, server, sender: new PointSender(store, send) };
}

it('sends a long backlog in order, at most 100 points at a time', async () => {
  const { store, server, sender } = await setUp(250);
  expect(await sender.flush(TRIP)).toEqual({ kind: 'sent', isWeak: false });
  expect(server.batches.map(([, ids]) => ids.length)).toEqual([100, 100, 50]);
  expect(server.batches.flatMap(([, ids]) => ids)).toEqual(
    Array.from({ length: 250 }, (_, index) => `p${index}`),
  );
  expect(await store.count()).toBe(0);
});

it.each([
  ['without signal', new TypeError('Failed to fetch')],
  ['when the server is down', new ApiRequestError(503, 'internal', '')],
  ['when it sends too often', new ApiRequestError(429, 'too_many_requests', '')],
])('keeps every point %s and sends them later', async (_name, failure) => {
  const { store, server, sender } = await setUp(3);
  server.failure = failure;
  expect(await sender.flush(TRIP)).toEqual({ kind: 'offline' });
  expect(await store.count()).toBe(3);
  server.failure = null;
  await sender.flush(TRIP);
  expect(server.batches).toEqual([[TRIP, ['p0', 'p1', 'p2']]]);
});

it('drops points that the server will never take, so they cannot block later ones', async () => {
  const { store, server, sender } = await setUp(2);
  server.failure = new ApiRequestError(409, 'trip_ended', '');
  expect(await sender.flush(TRIP)).toEqual({ kind: 'refused', error: server.failure });
  expect(await store.count()).toBe(0);
});

it('keeps points when the phone has to be linked again', async () => {
  const { store, server, sender } = await setUp(2);
  server.failure = new ApiRequestError(401, 'phone_unlinked', '');
  expect(await sender.flush(TRIP)).toMatchObject({ kind: 'refused' });
  expect(await store.count()).toBe(2);
});

it('never mixes two trips in one batch, and never sends twice at once', async () => {
  const { store, server, sender } = await setUp(2);
  await store.add('trip-2', point('later'));
  await Promise.all([sender.flush(TRIP), sender.flush(TRIP)]);
  expect(server.batches).toEqual([
    [TRIP, ['p0', 'p1']],
    ['trip-2', ['later']],
  ]);
});

it('forgets every point of a trip that is over, and goes on with the current one', async () => {
  const { store, server, sender } = await setUp(250);
  await store.add('trip-2', point('now'));
  server.refuse = TRIP;
  expect(await sender.flush('trip-2')).toEqual({ kind: 'sent', isWeak: false });
  expect(server.batches).toEqual([['trip-2', ['now']]]);
  expect(await store.count()).toBe(0);
});

it('says that the current trip is over, and leaves none of its points behind', async () => {
  const { store, server, sender } = await setUp(250);
  server.refuse = TRIP;
  expect(await sender.flush(TRIP)).toMatchObject({
    kind: 'refused',
    error: { code: 'trip_ended' },
  });
  expect(await store.count()).toBe(0);
});
