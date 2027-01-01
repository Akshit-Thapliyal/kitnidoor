/**
 * How well does matching find the roads of a ride? SIMULATED rides: only there do we know the
 * truth. Wrong metres = roads that were missed + roads that were not driven, as in the paper of
 * Newson and Krumm (2009), by the length of the ride.
 */
import type { Point } from '@kitnidoor/map';
import { costsFor, Matcher, randomFrom, rideAlong, type Fix } from '@kitnidoor/routing';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadRoads } from './roads.ts';

const RIDES = 40;
const { net, index, router } = loadRoads();
const costs = costsFor(net, 'car');
const isOpen = (road: number) =>
  Math.min(costs.ways[road * 2] ?? Infinity, costs.ways[road * 2 + 1] ?? Infinity) < Infinity;
const matcher = new Matcher(net, index, costs);

/** The simple method to compare with: every fix belongs to the nearest road. */
function nearestRoads(fixes: readonly Fix[]): Set<number> {
  return new Set(fixes.flatMap(({ at }) => index.nearest(at, isOpen)?.road ?? []));
}
const metresOf = (roads: Iterable<number>) =>
  [...roads].reduce((sum, road) => sum + (net.lengthM[road] ?? 0), 0);
const wrongM = (found: Set<number>, truth: Set<number>) =>
  metresOf([...truth].filter((road) => !found.has(road))) +
  metresOf([...found].filter((road) => !truth.has(road)));
const percent = (share: number) => `${(share * 100).toFixed(1)} %`;

function measure(everyS: number, errorM: number) {
  const random = randomFrom(11);
  const place = (): Point => [(random() - 0.5) * 13_000, (random() - 0.5) * 13_000];
  let [ridden, ours, simple, ms, count] = [0, 0, 0, 0, 0];
  while (count < RIDES) {
    const [from, to] = [index.around(place(), isOpen), index.around(place(), isOpen)];
    if (from.length === 0 || to.length === 0) continue;
    const way = router.find(costs, from, to);
    if (!way || way.ways.length < 25) continue;
    count++;
    const { fixes } = rideAlong(net, costs, way, { everyS, errorM, silent: 0.05 }, random);
    // The first and the last road are only driven in part. Leaving them out is fair to both.
    const truth = new Set(way.ways.slice(1, -1).map((one) => one >> 1));
    const ends = new Set([way.ways[0]! >> 1, way.ways.at(-1)! >> 1]);
    const started = performance.now();
    const pieces = matcher.match(fixes);
    ms += performance.now() - started;
    const found = new Set(pieces.flatMap(({ path }) => path.ways.map((one) => one >> 1)));
    const near = nearestRoads(fixes);
    for (const road of ends) {
      if (truth.has(road)) continue;
      found.delete(road);
      near.delete(road);
    }
    ridden += metresOf(truth);
    ours += wrongM(found, truth);
    simple += wrongM(near, truth);
  }
  return { everyS, errorM, ours: ours / ridden, simple: simple / ridden, msPerRide: ms / RIDES };
}

const results = [
  ...[1, 5, 10, 30, 60].map((everyS) => ({ everyS, errorM: 8 })),
  ...[4, 15, 25].map((errorM) => ({ everyS: 5, errorM })),
].map(({ everyS, errorM }) => measure(everyS, errorM));
for (const { everyS, errorM, ours, simple, msPerRide } of results) {
  console.log(
    `every ${everyS} s, error ${errorM} m: wrong ${percent(ours)} | nearest road ${percent(simple)} | ${msPerRide.toFixed(0)} ms a ride`,
  );
}
writeFileSync(
  path.resolve(import.meta.dirname, '../matching.json'),
  `${JSON.stringify({ isSimulated: true, rides: RIDES, results }, null, 2)}\n`,
);
