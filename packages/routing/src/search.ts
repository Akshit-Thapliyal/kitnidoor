import type { Point } from '@kitnidoor/map';
import { turnCost, type Costs } from './costs.ts';
import { Heap } from './heap.ts';
import type { Network } from './network.ts';
import type { OnRoad } from './snap.ts';

/** A way through the network, as the list of roads driven. */
export interface Path {
  ways: number[];
  seconds: number;
  from: OnRoad;
  to: OnRoad;
}

const NONE = -1;
/** The best answer so far: its last way, the way before that, and where it starts and ends. */
interface Found {
  seconds: number;
  before: number;
  way: number;
  /** Null if the start follows from the first way. */
  from: OnRoad | null;
  to: OnRoad;
}

/**
 * Finds the quickest way with A*. One step goes from a road into the next road, not from junction
 * to junction. So a turn can cost time, and "the best way to arrive here" knows from where.
 */
export class Router {
  readonly net: Network;
  /** Seconds until the end of each way. Only valid where `#round` is the present search. */
  readonly #seconds: Float64Array;
  readonly #before: Int32Array;
  readonly #round: Uint32Array;
  readonly #isDone: Uint8Array;
  readonly #heap = new Heap();
  #rounds = 0;
  /** How many ways the last search looked at. */
  settled = 0;

  constructor(net: Network) {
    this.net = net;
    this.#seconds = new Float64Array(net.roadCount * 2);
    this.#before = new Int32Array(net.roadCount * 2);
    this.#round = new Uint32Array(net.roadCount * 2);
    this.#isDone = new Uint8Array(net.roadCount * 2);
  }

  #reset(): void {
    this.#rounds++;
    this.#heap.clear();
    this.settled = 0;
  }

  #reach(way: number, seconds: number, before: number, guess: number): void {
    if (this.#round[way] === this.#rounds) {
      if (this.#isDone[way] || this.#seconds[way]! <= seconds) return;
    }
    this.#round[way] = this.#rounds;
    this.#isDone[way] = 0;
    this.#seconds[way] = seconds;
    this.#before[way] = before;
    this.#heap.push(seconds + guess, way);
  }

  /**
   * `leastSPerM` makes the guess: nobody is faster than this in a straight line, so the guess is
   * never too high and the answer is always the best. With 0 it is Dijkstra's plain search.
   */
  find(
    costs: Costs,
    from: OnRoad | readonly OnRoad[],
    to: OnRoad | readonly OnRoad[],
    leastSPerM = quickest(this.net, costs),
  ): Path | null {
    const { net } = this;
    const { ways, mode } = costs;
    const starts = [from].flat<(OnRoad | readonly OnRoad[])[]>();
    const goals = [to].flat<(OnRoad | readonly OnRoad[])[]>();
    this.#reset();
    const [goalX, goalY] = goals[0]?.at ?? [0, 0];
    // Other goals are a few steps from the first one. The guess allows for that.
    const apartM = Math.max(0, ...goals.map(({ at }) => Math.hypot(at[0] - goalX, at[1] - goalY)));
    const guessAt = (way: number) => {
      if (leastSPerM === 0) return 0;
      const head = net.head[way]!;
      const [x, y] = [net.junctions[head * 2]!, net.junctions[head * 2 + 1]!];
      return leastSPerM * Math.max(0, Math.hypot(x - goalX, y - goalY) - apartM);
    };
    const goalOf = new Map(goals.map((goal) => [goal.road, goal]));
    let best: Found | null = null;

    for (const start of starts) {
      const walkS = extraWalkS(start, starts);
      const goal = goalOf.get(start.road);
      for (const way of [start.road * 2, start.road * 2 + 1]) {
        if (ways[way] === Infinity) continue;
        const passed = shareUntil(net, way, start.alongM);
        const ahead = goal ? shareUntil(net, way, goal.alongM) - passed : -1;
        if (goal && ahead >= 0) {
          const seconds = ahead * ways[way]! + walkS + extraWalkS(goal, goals);
          if (!best || seconds < best.seconds) {
            best = { seconds, before: NONE, way, from: start, to: goal };
          }
        }
        this.#reach(way, walkS + ways[way]! * (1 - passed), NONE, guessAt(way));
      }
    }

    while (this.#heap.size > 0) {
      if (best && this.#heap.least >= best.seconds) break;
      const way = this.#heap.pop();
      if (this.#isDone[way]) continue;
      this.#isDone[way] = 1;
      this.settled++;
      const seconds = this.#seconds[way]!;
      const junction = net.head[way]!;
      for (let at = net.leavingAt[junction]!; at < net.leavingAt[junction + 1]!; at++) {
        const next = net.leaving[at]!;
        const cost = ways[next]!;
        if (cost === Infinity) continue;
        const arrived = seconds + turnCost(net, mode, way, next);
        const goal = goalOf.get(next >> 1);
        if (goal) {
          const total =
            arrived + cost * shareUntil(net, next, goal.alongM) + extraWalkS(goal, goals);
          if (!best || total < best.seconds) {
            best = { seconds: total, before: way, way: next, from: null, to: goal };
          }
        }
        if (this.#round[next] === this.#rounds && this.#isDone[next]) continue;
        this.#reach(next, arrived + cost, way, guessAt(next));
      }
    }
    if (!best) return null;
    const passed = [best.way];
    for (let way = best.before; way !== NONE; way = this.#before[way]!) passed.push(way);
    passed.reverse();
    const start = best.from ?? starts.find(({ road }) => road === passed[0]! >> 1);
    if (!start) return null;
    const walkS = extraWalkS(start, starts) + extraWalkS(best.to, goals);
    return { ways: passed, seconds: best.seconds - walkS, from: start, to: best.to };
  }

  /**
   * Seconds from a place to the start and end of all ways within a time. For walking to stops and
   * for matching recorded rides.
   */
  spread(
    costs: Costs,
    from: OnRoad,
    mostS: number,
    visit: (way: number, seconds: number) => void,
  ): void {
    const { net } = this;
    this.#reset();
    for (const way of [from.road * 2, from.road * 2 + 1]) {
      if (costs.ways[way] === Infinity) continue;
      const left = 1 - shareUntil(net, way, from.alongM);
      this.#reach(way, costs.ways[way]! * left, NONE, 0);
    }
    while (this.#heap.size > 0) {
      const way = this.#heap.pop();
      if (this.#isDone[way]) continue;
      this.#isDone[way] = 1;
      const seconds = this.#seconds[way]!;
      visit(way, seconds);
      if (seconds > mostS) continue;
      const junction = net.head[way]!;
      for (let at = net.leavingAt[junction]!; at < net.leavingAt[junction + 1]!; at++) {
        const next = net.leaving[at]!;
        const cost = costs.ways[next]!;
        if (cost === Infinity || (this.#round[next] === this.#rounds && this.#isDone[next]))
          continue;
        this.#reach(next, seconds + turnCost(net, costs.mode, way, next) + cost, way, 0);
      }
    }
  }

  /** The way that led to `way` in the last search or spread, or -1. */
  before(way: number): number {
    return this.#round[way] === this.#rounds ? this.#before[way]! : NONE;
  }
}

const WALK_S_PER_M = 1.5;
/**
 * Crossing the road to the better side costs a walk. It decides between the sides, but is not part
 * of the time that is shown.
 */
function extraWalkS(place: OnRoad, all: readonly OnRoad[]): number {
  return Math.max(0, place.awayM - (all[0]?.awayM ?? 0)) * WALK_S_PER_M;
}

/** Which part of a way lies before a place on its road, 0 to 1. */
export function shareUntil(net: Network, way: number, alongM: number): number {
  const share = Math.min(1, Math.max(0, alongM / net.lengthM[way >> 1]!));
  return way & 1 ? 1 - share : share;
}

const quickestOf = new WeakMap<Costs, number>();
/** Seconds per metre of the quickest way anywhere. A straight line cannot beat it. */
export function quickest(net: Network, costs: Costs): number {
  const known = quickestOf.get(costs);
  if (known !== undefined) return known;
  let least = Infinity;
  for (const [way, seconds] of costs.ways.entries()) {
    const [a, b] = [net.junctionAt(net.tail[way]!), net.junctionAt(net.head[way]!)];
    const straightM = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (straightM > 0) least = Math.min(least, seconds / straightM);
  }
  // Rounding must not lift the guess above the truth.
  const safe = Number.isFinite(least) ? least * 0.999 : 0;
  quickestOf.set(costs, safe);
  return safe;
}

/** The line of a path, from the place where it joins the road to the place where it leaves it. */
export function lineOf(net: Network, path: Path): Point[] {
  const line: Point[] = [];
  for (const [index, way] of path.ways.entries()) {
    const shape = net.shapeOf(way);
    const lengthM = net.lengthM[way >> 1]!;
    const isLast = index === path.ways.length - 1;
    const first = index === 0 ? shareUntil(net, way, path.from.alongM) * lengthM : 0;
    const last = isLast ? shareUntil(net, way, path.to.alongM) * lengthM : lengthM;
    let passedM = 0;
    if (index === 0) line.push(path.from.at);
    for (const [at, point] of shape.entries()) {
      const before = shape[at - 1];
      if (before) passedM += Math.hypot(point[0] - before[0], point[1] - before[1]);
      if (passedM > first + 0.2 && passedM < last - 0.2) line.push(point);
    }
    if (isLast) line.push(path.to.at);
    else line.push(shape.at(-1) ?? path.to.at);
  }
  return line.filter(
    ([x, y], index) => index === 0 || x !== line[index - 1]?.[0] || y !== line[index - 1]?.[1],
  );
}

/** Metres of a path. */
export function lengthOf(net: Network, path: Path): number {
  const [first, last] = [path.ways[0]!, path.ways.at(-1)!];
  const lengthM = (way: number) => net.lengthM[way >> 1]!;
  const whole = path.ways.reduce((sum, way) => sum + lengthM(way), 0);
  return (
    whole -
    shareUntil(net, first, path.from.alongM) * lengthM(first) -
    (1 - shareUntil(net, last, path.to.alongM)) * lengthM(last)
  );
}
