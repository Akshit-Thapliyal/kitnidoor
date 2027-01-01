import type { NewRide } from '@kitnidoor/shared';
import { cityNetworkSchema, savedRideSchema } from '@kitnidoor/shared';
import { costsFor, lengthOf, Matcher, randomFrom, rideAlong, type Path } from '@kitnidoor/routing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cityRoads, projection, type CityRoads } from '../src/city/roads.ts';
import { cityRides } from '../src/db/schema.ts';
import { CityNetworks } from '../src/services/city-network.ts';
import { shareRide, withdrawRide } from '../src/services/city-rides.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let roads: CityRoads;
let path: Path;
beforeAll(async () => {
  context = await startTestApp();
  roads = await cityRoads();
  const isOpen = () => true;
  // From the bus station to the Clock Tower.
  const from = roads.index.around(projection.toMetres(77.998, 30.288), isOpen);
  const to = roads.index.around(projection.toMetres(78.0419, 30.3246), isOpen);
  path = roads.router.find(roads.costs, from, to)!;
});
afterAll(() => context.close());

/** A SIMULATED ride, cleaned on the phone as the app does it. */
function cleanedRide(seed = 1): NewRide {
  const { net, costs, index } = roads;
  const { fixes } = rideAlong(net, costs, path, { everyS: 5, errorM: 8 }, randomFrom(seed));
  const placed = new Matcher(net, index, costsFor(net, 'car'))
    .match(fixes)
    .flatMap((p) => p.placed);
  return {
    kind: 'vikram',
    line: ' ISBT ',
    startedAt: new Date(Date.now() - 3600_000).toISOString(),
    points: placed.map(({ at, timeS }) => [...projection.toLngLat(...at), timeS]),
  };
}
const post = (payload: object) =>
  context.app.inject({ method: 'POST', url: '/api/city/rides', payload });
const remove = (id: string, deleteCode: string) =>
  context.app.inject({ method: 'DELETE', url: `/api/city/rides/${id}`, payload: { deleteCode } });

describe('sharing a ride', () => {
  it('keeps the ride and nothing about who rode, and lets only the same phone delete it', async () => {
    const response = await post(cleanedRide());
    expect(response.statusCode).toBe(201);
    const { id, deleteCode, lengthM } = savedRideSchema.parse(response.json());
    expect(Math.abs(lengthM - lengthOf(roads.net, path))).toBeLessThan(150);

    const [ride] = await context.db.select().from(cityRides);
    expect(Object.keys(ride!).sort()).toEqual(
      [
        'id',
        'kind',
        'line',
        'day',
        'startS',
        'points',
        'lengthM',
        'seconds',
        'waitS',
        'deleteCodeHash',
      ].sort(),
    );
    expect(ride!.line).toBe('ISBT');
    expect(JSON.stringify(ride)).not.toContain(deleteCode);

    expect((await remove(id, 'x'.repeat(43))).statusCode).toBe(404);
    expect((await remove(id, deleteCode)).statusCode).toBe(204);
    expect((await remove(id, deleteCode)).statusCode).toBe(404);
    expect(await context.db.select().from(cityRides)).toEqual([]);
  });

  it('writes down the time in Dehradun', async () => {
    const ride = { ...cleanedRide(), kind: 'bus' as const, line: '', waitS: 240 };
    const now = new Date('2027-01-01T20:00:00Z');
    await shareRide(context.db, { ...ride, startedAt: '2027-01-01T19:15:30Z' }, now);
    const [saved] = await context.db.select().from(cityRides);
    expect(saved).toMatchObject({ day: '2027-01-02', startS: 45 * 60 + 30, waitS: 240 });
  });

  it('refuses rides that cannot be true', async () => {
    const ride = cleanedRide();
    const codeOf = async (more: Partial<NewRide>) =>
      (await post({ ...ride, ...more })).json<{ error: { code: string } }>().error.code;
    expect(await codeOf({ points: ride.points.slice(0, 11) })).toBe('ride_too_short');
    expect(await codeOf({ points: ride.points.map(([x, y, s]) => [x, y, s / 6]) })).toBe(
      'ride_too_fast',
    );
    // A straight line through houses and fields has no roads.
    const line = Array.from({ length: 40 }, (_, at) => [78.09 + at / 4000, 30.44, at * 9] as const);
    expect(await codeOf({ points: line.map(([...point]) => point) })).toMatch(
      /^ride_(too_short|off_road)$/,
    );
    expect(await codeOf({ startedAt: '2020-01-01T00:00:00Z' })).toBe('ride_wrong_time');
    expect(await codeOf({ points: [] })).toBe('invalid_input');
    expect(await codeOf({ kind: 'car' as 'bus' })).toBe('invalid_input');
  });

  it('shows a route after three rides, and takes it back when one is deleted', async () => {
    const network = async () => {
      const response = await context.app.inject('/api/city/network');
      expect(response.statusCode).toBe(200);
      return cityNetworkSchema.parse(response.json());
    };
    await context.db.delete(cityRides);
    expect(await network()).toMatchObject({
      isSimulated: false,
      rides: 0,
      routes: [],
      traffic: { ways: [] },
    });

    const startedAt = new Date(Date.now() - 3600_000).toISOString();
    const rides = [];
    for (const seed of [11, 12, 13]) {
      rides.push(
        await shareRide(context.db, { ...cleanedRide(seed), line: '7', startedAt, waitS: 300 }),
      );
    }
    // A second app has no memory of the first one.
    const fresh = new CityNetworks(context.db);
    const { routes, traffic, rides: count } = cityNetworkSchema.parse(await fresh.now());
    expect(count).toBe(3);
    expect(routes).toHaveLength(1);
    expect(routes[0]).toMatchObject({ kind: 'vikram', name: '7', rides: 3, waitS: 300 });
    expect(Math.abs(routes[0]!.lengthM - lengthOf(roads.net, path))).toBeLessThan(250);
    expect(traffic.ways.length).toBeGreaterThan(20);
    // Nothing leads back to a ride.
    expect(JSON.stringify({ routes, traffic })).not.toMatch(
      new RegExp(rides.map(({ id }) => id).join('|')),
    );

    await withdrawRide(context.db, rides[0]!.id, rides[0]!.deleteCode);
    fresh.removed(rides[0]!.id);
    expect(await fresh.now()).toMatchObject({ routes: [], traffic: { ways: [] } });
  });

  it('stops whoever sends too many', async () => {
    let last = 0;
    for (let count = 0; count < 25; count++) last = (await post({})).statusCode;
    expect(last).toBe(429);
  });
});
