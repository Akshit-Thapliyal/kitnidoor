import type { Point } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { randomFrom } from '@kitnidoor/routing';
import { Planner, walkBetween, type PlanRoute, type Trip } from '../src/index.ts';

const NOON = 12 * 3600;
/** A route with a stop every kilometre, 200 s apart. */
const route = (from: Point, to: Point, more: Partial<PlanRoute> = {}): PlanRoute => {
  const count = Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 1000);
  const stops = Array.from({ length: count + 1 }, (_, at) => ({
    at: [
      from[0] + ((to[0] - from[0]) * at) / count,
      from[1] + ((to[1] - from[1]) * at) / count,
    ] as Point,
    afterS: at * 200,
  }));
  return { stops, waitS: 300, seenS: [7 * 3600, 20 * 3600], ...more };
};
const east = route([0, 0], [10_000, 0]);
const north = route([6000, 100], [6000, 8000]);
const ridesOf = (trip: Trip | undefined) =>
  trip?.legs.flatMap((leg) => (leg.kind === 'ride' ? [[leg.route, leg.board, leg.alight]] : []));

describe('planning a trip', () => {
  it('walks to a stop, rides, and walks to the goal', () => {
    const [trip] = new Planner([east]).trips([2000, 300], [8000, -200], NOON);
    expect(ridesOf(trip)).toEqual([[0, 2, 8]]);
    expect(trip!.legs.map(({ kind }) => kind)).toEqual(['walk', 'ride', 'walk']);
    const walkS = ((300 + 200) * 1.32) / 1.33;
    expect(trip!.arriveS).toBeCloseTo(NOON + walkS + 300 + 6 * 200, 0);
  });

  it('adds up to the arrival time that is shown', () => {
    const [trip] = new Planner([east, north]).trips([0, 100], [6000, 7000], NOON);
    const sum = trip!.legs.reduce(
      (all, leg) => all + leg.seconds + (leg.kind === 'ride' ? leg.waitS : 0),
      0,
    );
    // Only finding the stop for a change is not a leg of its own.
    expect(trip!.arriveS - trip!.departS - sum).toBeCloseTo(60, 0);
  });

  it('changes where two routes meet', () => {
    const [trip] = new Planner([east, north]).trips([0, 100], [6100, 7000], NOON);
    expect(ridesOf(trip)).toEqual([
      [0, 0, 6],
      [1, 0, 7],
    ]);
  });

  it('never rides against the direction of a route', () => {
    const trips = new Planner([east]).trips([8000, 0], [2000, 0], NOON);
    expect(trips.flatMap((trip) => ridesOf(trip))).toEqual([]);
  });

  it('prefers the frequent route, and offers the other one too', () => {
    const rare = { ...east, waitS: 1500 };
    const trips = new Planner([rare, east]).trips([0, 0], [9000, 0], NOON);
    expect(trips.map((trip) => ridesOf(trip)![0]![0])).toEqual([1, 0]);
  });

  it('walks short ways', () => {
    const [trip] = new Planner([east]).trips([1000, 0], [1500, 0], NOON);
    expect(trip!.legs.map(({ kind }) => kind)).toEqual(['walk']);
  });

  it('answers at night with the first ride of the morning', () => {
    const [late] = new Planner([east]).trips([0, 0], [9000, 0], 23.5 * 3600);
    expect(late!.departS).toBe(86_400 + 7 * 3600);
    const [early] = new Planner([east]).trips([0, 0], [9000, 0], 3 * 3600);
    expect(early!.departS).toBe(7 * 3600);
  });

  it('has no answer without routes', () => {
    expect(new Planner([]).trips([0, 0], [9000, 0], NOON)).toEqual([]);
  });
});

/** Tries every combination of up to three rides. Slow, but it cannot miss anything. */
function bestOfAll(routes: PlanRoute[], from: Point, to: Point): number {
  let best = Infinity;
  const goOn = (at: Point, atS: number, rides: number, mostWalkM: number) => {
    if (rides > 0) {
      const walk = walkBetween(at, to);
      if (walk.lengthM <= 1500) best = Math.min(best, atS + walk.seconds);
    }
    if (rides === 3) return;
    for (const { stops, waitS } of routes) {
      for (const [board, first] of stops.entries()) {
        const walk = walkBetween(at, first.at);
        if (walk.lengthM > mostWalkM) continue;
        const readyS = atS + walk.seconds + (rides > 0 ? 60 : 0) + waitS;
        for (const last of stops.slice(board + 1)) {
          goOn(last.at, readyS + last.afterS - first.afterS, rides + 1, 399.9);
        }
      }
    }
  };
  goOn(from, NOON, 0, 1500);
  return best;
}

it('is as good as trying every combination, in 1,500 random cities', () => {
  const random = randomFrom(5);
  let found = 0;
  for (let city = 0; city < 1500; city++) {
    const place = (): Point => [random() * 5000, random() * 5000];
    const routes = Array.from({ length: 5 }, () => ({
      ...route(place(), place()),
      waitS: 60 + random() * 900,
    })).filter(({ stops }) => stops.length > 2);
    const [from, to] = [place(), place()];
    const best = bestOfAll(routes, from, to);
    const rides = new Planner(routes)
      .trips(from, to, NOON)
      .filter(({ legs }) => legs.some(({ kind }) => kind === 'ride'));
    if (best === Infinity) {
      expect(rides).toEqual([]);
      continue;
    }
    // Trips that take twice as long as walking are left out on purpose.
    if (rides.length === 0) continue;
    found++;
    expect(rides[0]!.arriveS).toBeCloseTo(best, 3);
  }
  expect(found).toBeGreaterThan(200);
});
