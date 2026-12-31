/**
 * Compares the fast search with plain Dijkstra on random trips across the valley. Both must find
 * the same cost. The random numbers are the same each time.
 */
import { randomFrom } from './random.ts';
import { loadRoads } from './roads.ts';
import type { Point } from '@kitnidoor/map';
import { costsFor, MODES } from '@kitnidoor/routing';

const TRIPS = 60;
const { net, index, router } = loadRoads();
const random = randomFrom(7);
const placeWithin = (halfM: number): Point => [
  (random() - 0.5) * 2 * halfM,
  (random() - 0.5) * 2 * halfM,
];
const timed = <T>(times: number[], work: () => T): T => {
  const from = performance.now();
  const result = work();
  times.push(performance.now() - from);
  return result;
};
const words = (times: number[]) => {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (share: number) => (sorted[Math.floor(sorted.length * share)] ?? 0).toFixed(1);
  return `median ${at(0.5)} ms, 95% within ${at(0.95)} ms`;
};

for (const mode of MODES) {
  const costs = costsFor(net, mode);
  const isOpen = (road: number) =>
    Math.min(costs.ways[road * 2] ?? Infinity, costs.ways[road * 2 + 1] ?? Infinity) < Infinity;
  const [fast, plain]: [number[], number[]] = [[], []];
  let different = 0;
  for (let trip = 0; trip < TRIPS; trip++) {
    // Every second trip stays within the city.
    const halfM = trip % 2 === 0 ? 7000 : 28_000;
    const from = index.around(placeWithin(halfM), isOpen);
    const to = index.around(placeWithin(halfM), isOpen);
    if (from.length === 0 || to.length === 0) continue;
    const found = timed(fast, () => router.find(costs, from, to));
    const truth = timed(plain, () => router.find(costs, from, to, 0));
    if (Math.abs((found?.seconds ?? -1) - (truth?.seconds ?? -1)) > 0.01) different++;
  }
  console.log(`${mode}: ${fast.length} trips, ${different} different`);
  console.log(`  A*        ${words(fast)}\n  Dijkstra  ${words(plain)}`);
}
