/**
 * How well are the slow hours of roads learned? SIMULATED rides in an invented traffic, see
 * sample-city.ts. New rides that were not learned from are predicted in three ways.
 */
import { drivesOf, randomFrom } from '@kitnidoor/routing';
import { learnTraffic, type Ride, type RoadPace } from '@kitnidoor/transit';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { costs, net, rideOn, trafficOn, trueRoutes } from './sample-city.ts';

const SEED = Number(process.env.SEED ?? 31);
const COUNTS = [5, 10, 20, 40];
const TESTS_EACH = 12;
const random = randomFrom(SEED);
const routes = trueRoutes(random);
const ridesFor = (count: number) =>
  routes.flatMap((route) =>
    Array.from({ length: count }, () => rideOn(route, random, { hasTraffic: true })),
  );
const tests = ridesFor(TESTS_EACH);

/** Seconds that a ride took, and what each road should have taken on clear roads. */
const sumOf = (ride: Ride, paceAt: (way: number, hour: number) => number) => {
  const hour = Math.floor(ride.startS / 3600);
  let [seconds, guessS] = [0, 0];
  for (const piece of ride.pieces) {
    for (const drive of drivesOf(net, piece)) {
      const share = drive.lengthM / Math.max(1, net.lengthM[drive.way >> 1]!);
      seconds += drive.seconds;
      guessS += costs.ways[drive.way]! * share * paceAt(drive.way, hour);
    }
  }
  return { seconds, guessS };
};
/** Average error in percent of the time. Buses stop, so each method learns how much that adds. */
function errorOf(train: readonly Ride[], paceAt: (way: number, hour: number) => number): number {
  const slower = { bus: [] as number[], vikram: [] as number[] };
  for (const ride of train) {
    const { seconds, guessS } = sumOf(ride, paceAt);
    slower[ride.kind].push(seconds / guessS);
  }
  const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1] ?? 1;
  const usual = { bus: middle(slower.bus), vikram: middle(slower.vikram) };
  let sum = 0;
  for (const ride of tests) {
    const { seconds, guessS } = sumOf(ride, paceAt);
    sum += Math.abs(guessS * usual[ride.kind] - seconds) / seconds;
  }
  return (sum / tests.length) * 100;
}
/** How far the learned pace is from the invented one, where it was learned. */
function awayFromTruth(paces: readonly RoadPace[]): number {
  const ratios = paces.flatMap(({ way, byHour }) =>
    byHour.flatMap((pace, hour) =>
      pace === null ? [] : [Math.log(pace / trafficOn(way, hour + 0.5))],
    ),
  );
  // Only differences between roads and hours can be learned, not a factor for all of them.
  const shift = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
  const off = ratios.map((value) => Math.abs(value - shift)).sort((a, b) => a - b);
  return (Math.exp(off[off.length >> 1] ?? 0) - 1) * 100;
}

const round = (value: number) => Math.round(value * 10) / 10;
const train: Ride[] = [];
let had = 0;
const results = COUNTS.map((count) => {
  train.push(...ridesFor(count - had));
  had = count;
  const started = performance.now();
  const paces = learnTraffic(net, costs, train);
  const ms = Math.round(performance.now() - started);
  const known = new Map(paces.map((pace) => [pace.way, pace]));
  const result = {
    ridesPerDirection: count,
    roads: paces.length,
    clearRoads: round(errorOf(train, () => 1)),
    learned: round(errorOf(train, (way, hour) => known.get(way)?.byHour[hour] ?? 1)),
    perfect: round(errorOf(train, (way, hour) => trafficOn(way, hour + 0.5))),
    offFromTruth: round(awayFromTruth(paces)),
    ms,
  };
  console.log(result);
  return result;
});
if (process.env.SEED === undefined) {
  const file = path.resolve(import.meta.dirname, '../traffic.json');
  const about = { isSimulated: true, testRides: tests.length, unit: 'percent of the travel time' };
  writeFileSync(file, `${JSON.stringify({ ...about, results }, null, 2)}\n`);
}
