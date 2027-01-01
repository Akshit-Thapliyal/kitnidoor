/**
 * How many rides does it take until the network is found? SIMULATED: see sample-city.ts.
 */
import { randomFrom } from '@kitnidoor/routing';
import {
  discover,
  fitOf,
  placesOf,
  startsOf,
  type FoundRoute,
  type Ride,
} from '@kitnidoor/transit';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { net, rideOn, trueRoutes } from './sample-city.ts';

const SEED = Number(process.env.SEED ?? 21);
const NAMED = Number(process.env.NAMED ?? 0.5);
const NEAR_M = 80;
const COUNTS = [3, 5, 10, 20, 40];
const random = randomFrom(SEED);
const truth = trueRoutes(random).map((route) => {
  const { ways } = route.path;
  const before = route.path.from;
  const wholeM = net.lengthM[ways[0]! >> 1]!;
  return {
    ...route,
    chain: { ways, startsM: startsOf(net, ways) },
    skipM: ways[0]! & 1 ? wholeM - before.alongM : before.alongM,
  };
});
const percent = (value: number) => `${(value * 100).toFixed(0)} %`;
const metres = (ways: Iterable<number>) =>
  [...ways].reduce((sum, way) => sum + net.lengthM[way >> 1]!, 0);

function judge(found: FoundRoute[]) {
  let [trueM, foundM, rightM, stopsTrue, stopsFound, stopsRight, wholeRoutes] = [
    0, 0, 0, 0, 0, 0, 0,
  ];
  const offsets: number[] = [];
  for (const route of truth) {
    trueM += route.lengthM;
    stopsTrue += route.stops.length;
    // The found route that covers most of it.
    const best = found
      .filter(({ kind }) => kind === route.kind)
      .map((one) => ({ one, fit: fitOf(one, route.chain, placesOf(route.chain.ways)) }))
      .sort((a, b) => (b.fit?.commonM ?? 0) - (a.fit?.commonM ?? 0))[0];
    if (!best?.fit) continue;
    rightM += Math.min(route.lengthM, best.fit.commonM);
    if (best.fit.commonM > route.lengthM * 0.9) wholeRoutes++;
    const places = best.one.stops.flatMap(({ atM }) => {
      const at = best.one.startsM.findLastIndex((startM) => startM <= atM);
      const place = best.fit!.places[Math.min(at, best.one.ways.length - 1)];
      if (place === undefined || place < 0) return [];
      return [route.chain.startsM[place]! + atM - best.one.startsM[at]! - route.skipM];
    });
    for (const stop of route.stops) {
      const awayM = Math.min(...places.map((at) => Math.abs(at - stop)));
      if (awayM > NEAR_M) continue;
      stopsRight++;
      offsets.push(awayM);
    }
  }
  // What was found, but is on no true route of this kind.
  let falseM = 0;
  for (const one of found) {
    foundM += one.startsM.at(-1)!;
    stopsFound += one.stops.length;
    const right = new Set(
      truth.filter(({ kind }) => kind === one.kind).flatMap(({ path }) => path.ways),
    );
    falseM += metres(one.ways.filter((way) => !right.has(way)));
  }
  offsets.sort((a, b) => a - b);
  return {
    routes: found.length,
    wholeRoutes,
    found: rightM / trueM,
    wrong: falseM / Math.max(1, foundM),
    stopsFound: stopsRight / stopsTrue,
    stopsRight: Math.min(1, stopsRight / Math.max(1, stopsFound)),
    stopErrorM: Math.round(offsets[offsets.length >> 1] ?? 0),
  };
}

const rides: Ride[][] = truth.map(() => []);
const results = COUNTS.map((count) => {
  for (const [index, route] of truth.entries()) {
    while (rides[index]!.length < count)
      rides[index]!.push(rideOn(route, random, { tellsName: NAMED }));
  }
  const started = performance.now();
  const found = discover(net, rides.flat());
  const ms = Math.round(performance.now() - started);
  const result = { ridesPerDirection: count, ...judge(found), ms };
  console.log(
    `${count} rides each: ${result.routes} routes (${result.wholeRoutes} of ${truth.length} complete), ` +
      `${percent(result.found)} of all metres found, ${percent(result.wrong)} wrong, stops ` +
      `${percent(result.stopsFound)} found, ${percent(result.stopsRight)} right, off by ${result.stopErrorM} m, ${ms} ms`,
  );
  return result;
});
if (process.env.SEED === undefined && process.env.NAMED === undefined) {
  const file = path.resolve(import.meta.dirname, '../discovery.json');
  writeFileSync(
    file,
    `${JSON.stringify({ isSimulated: true, routes: truth.length, results }, null, 2)}\n`,
  );
}
