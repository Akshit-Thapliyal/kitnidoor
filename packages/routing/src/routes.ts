import type { Point } from '@kitnidoor/map';
import { turnCost, type Costs } from './costs.ts';
import { ALLOWS, turnDeg, type Network } from './network.ts';
import { lengthOf, lineOf, shareUntil, type Path, type Router } from './search.ts';
import type { RoadIndex } from './snap.ts';

export type Turn =
  | 'start'
  | 'straight'
  | 'slightLeft'
  | 'left'
  | 'sharpLeft'
  | 'slightRight'
  | 'right'
  | 'sharpRight'
  | 'turnBack'
  | 'roundabout';

export interface Step {
  turn: Turn;
  /** At a roundabout: which exit, counted from 1. */
  exit: number;
  /** The road that is taken now. Empty without a name. */
  name: string;
  nameHi: string;
  lengthM: number;
  seconds: number;
  at: Point;
}
export interface Route {
  /** The roads themselves, to look at the same way at another hour. */
  path: Path;
  line: Point[];
  lengthM: number;
  seconds: number;
  climbM: number;
  dropM: number;
  steps: Step[];
  /** The named road that this route follows longest, to tell the choices apart. */
  via: { name: string; nameHi: string } | null;
  /** Metres on foot between the chosen places and the road. */
  walkM: [atStart: number, atEnd: number];
}

/** Another way must differ in at least this part of its length, and not take much longer. */
const MOST_SHARED = 0.7;
const MOST_LONGER = 1.4;
const SPARE_S = 120;
/** Roads that were used already count as this much slower, so the next search looks elsewhere. */
const USED_FACTOR = 1.45;
const TRIES = 5;

export type NoRoute = 'noRoadAtStart' | 'noRoadAtEnd' | 'noWay';

/** The quickest way first, then others that are worth a look. */
export function routesBetween(
  router: Router,
  index: RoadIndex,
  costs: Costs,
  from: Point,
  to: Point,
  most = 3,
): Route[] | NoRoute {
  const { net } = router;
  const isOpen = (road: number) =>
    costs.ways[road * 2]! < Infinity || costs.ways[road * 2 + 1]! < Infinity;
  const [start, end] = [index.around(from, isOpen), index.around(to, isOpen)];
  if (start.length === 0) return 'noRoadAtStart';
  if (end.length === 0) return 'noRoadAtEnd';
  const best = router.find(costs, start, end);
  if (!best) return 'noWay';
  const paths = [best];
  const penalised: Costs = { mode: costs.mode, ways: costs.ways.slice() };
  let last = best;
  for (let attempt = 0; attempt < TRIES && paths.length < most; attempt++) {
    for (const way of last.ways) {
      penalised.ways[way]! *= USED_FACTOR;
      penalised.ways[way ^ 1]! *= USED_FACTOR;
    }
    // The guess from the real costs stays right, because roads only became slower.
    const other = router.find(penalised, start, end);
    if (!other) break;
    last = other;
    other.seconds = secondsOf(net, costs, other);
    const isQuick = other.seconds <= best.seconds * MOST_LONGER + SPARE_S;
    const isNew = paths.every((path) => sharedPart(net, other, path) < MOST_SHARED);
    if (isQuick && isNew) paths.push(other);
  }
  paths.sort((a, b) => a.seconds - b.seconds);
  const names = viaNames(net, paths);
  return paths.map((path, at) => describe(net, costs, path, names[at] ?? 0));
}

/** Seconds of a path at the real costs. */
export function secondsOf(net: Network, costs: Costs, path: Path): number {
  let seconds = 0;
  for (const [index, way] of path.ways.entries()) {
    seconds += costs.ways[way]! * partOf(net, path, index);
    const before = path.ways[index - 1];
    if (before !== undefined) seconds += turnCost(net, costs.mode, before, way);
  }
  return seconds;
}

/** Which part of a way in a path is really driven. Only the first and last are cut. */
function partOf(net: Network, path: Path, index: number): number {
  const way = path.ways[index]!;
  const first = index === 0 ? shareUntil(net, way, path.from.alongM) : 0;
  const last = index === path.ways.length - 1 ? shareUntil(net, way, path.to.alongM) : 1;
  return Math.max(0, last - first);
}

function sharedPart(net: Network, path: Path, other: Path): number {
  const known = new Set(other.ways);
  let [shared, whole] = [0, 0];
  for (const way of path.ways) {
    const lengthM = net.lengthM[way >> 1]!;
    whole += lengthM;
    if (known.has(way)) shared += lengthM;
  }
  return shared / whole;
}

/** The longest named road of each path, if possible one that the other paths do not use. */
function viaNames(net: Network, paths: readonly Path[]): number[] {
  const lengths = paths.map(({ ways }) => {
    const byName = new Map<number, number>();
    for (const way of ways) {
      const name = net.name[way >> 1]!;
      if (name > 0) byName.set(name, (byName.get(name) ?? 0) + net.lengthM[way >> 1]!);
    }
    return byName;
  });
  return lengths.map((mine, index) => {
    const score = ([name, lengthM]: [number, number]) =>
      lengthM -
      Math.max(0, ...lengths.map((other, at) => (at === index ? 0 : (other.get(name) ?? 0))));
    const [best] = [...mine].sort((a, b) => score(b) - score(a) || b[1] - a[1]);
    return best?.[0] ?? 0;
  });
}

function describe(net: Network, costs: Costs, path: Path, via: number): Route {
  let [climbM, dropM] = [0, 0];
  for (const [index, way] of path.ways.entries()) {
    const [up, down] = [net.climbM[way >> 1]!, net.dropM[way >> 1]!];
    const part = partOf(net, path, index);
    climbM += (way & 1 ? down : up) * part;
    dropM += (way & 1 ? up : down) * part;
  }
  return {
    path,
    line: lineOf(net, path),
    lengthM: lengthOf(net, path),
    seconds: path.seconds,
    climbM,
    dropM,
    steps: stepsOf(net, costs, path),
    via: via > 0 ? { ...net.names[via]! } : null,
    walkM: [path.from.awayM, path.to.awayM],
  };
}

function turnFor(angle: number): Turn {
  const size = Math.abs(angle);
  if (size > 165) return 'turnBack';
  if (size < 25) return 'straight';
  const isLeft = angle < 0;
  if (size < 50) return isLeft ? 'slightLeft' : 'slightRight';
  if (size < 125) return isLeft ? 'left' : 'right';
  return isLeft ? 'sharpLeft' : 'sharpRight';
}

/** What to do on the way: one step for each real decision, not for each junction. */
export function stepsOf(net: Network, costs: Costs, path: Path): Step[] {
  const steps: (Step & { name_: number })[] = [];
  const isRound = (way: number) => (net.allows[way >> 1]! & ALLOWS.roundabout) !== 0;
  /** Exits passed so far on a roundabout, or null elsewhere. */
  let passed: number | null = null;
  for (const [index, way] of path.ways.entries()) {
    const part = partOf(net, path, index);
    const lengthM = net.lengthM[way >> 1]! * part;
    const before = path.ways[index - 1];
    const name = net.name[way >> 1]!;
    const seconds =
      costs.ways[way]! * part + (before === undefined ? 0 : turnCost(net, costs.mode, before, way));
    const junction = net.tail[way]!;
    const step = (turn: Turn, exit = 0) =>
      steps.push({
        turn,
        exit,
        ...net.names[name]!,
        name_: name,
        lengthM,
        seconds,
        at: index === 0 ? path.from.at : net.junctionAt(junction),
      });
    const goOn = () => {
      const last = steps.at(-1)!;
      last.lengthM += lengthM;
      last.seconds += seconds;
      // A road often gets its name only after the junction.
      if (last.name_ === 0 && name > 0 && last.lengthM < 150) {
        Object.assign(last, net.names[name], { name_: name });
      }
    };
    if (before === undefined) {
      step('start');
      if (isRound(way)) passed = 0;
      continue;
    }
    if (isRound(way) && costs.mode !== 'foot') {
      // Where a car enters, the road behind it is no exit.
      passed = passed === null ? 0 : passed + exitsAt(net, costs, way);
      goOn();
      continue;
    }
    if (passed !== null) {
      step('roundabout', passed + 1);
      passed = null;
      continue;
    }
    const angle = turnDeg(net.endDeg[before]!, net.startDeg[way]!);
    const turn = (way ^ 1) === before ? 'turnBack' : turnFor(angle);
    const last = steps.at(-1)!;
    const isNewName = name !== last.name_ && name > 0 && last.name_ > 0;
    const isDecision = net.roadsAt(junction) > 2;
    // Staying on the same road through its bends is not a step.
    const staysOn = name > 0 && name === last.name_ && Math.abs(angle) < 60;
    if (turn === 'turnBack' || (isDecision && turn !== 'straight' && !staysOn) || isNewName) {
      step(turn);
    } else goOn();
  }
  return tidy(steps).map(({ name_: _, ...step }) => step);
}

/** Exits that a car passes when it enters this piece of a roundabout. */
function exitsAt(net: Network, costs: Costs, way: number): number {
  let exits = 0;
  const junction = net.tail[way]!;
  for (let at = net.leavingAt[junction]!; at < net.leavingAt[junction + 1]!; at++) {
    const next = net.leaving[at]!;
    const isRound = (net.allows[next >> 1]! & ALLOWS.roundabout) !== 0;
    if (!isRound && costs.ways[next]! < Infinity) exits++;
  }
  return exits;
}

/** Two bends within a few metres are one crossing to a driver: the short piece between them goes. */
function tidy<T extends Step>(steps: T[]): T[] {
  const kept: T[] = [];
  for (const step of steps) {
    const last = kept.at(-1);
    if (last && kept.length > 1 && last.lengthM < 12 && last.turn !== 'roundabout') {
      const isSame = step.turn === 'straight' || step.turn.startsWith('slight');
      const turn = isSame
        ? last.turn
        : last.turn === 'straight' || last.turn.startsWith('slight')
          ? step.turn
          : null;
      if (turn) {
        kept[kept.length - 1] = {
          ...step,
          turn,
          at: last.at,
          lengthM: last.lengthM + step.lengthM,
          seconds: last.seconds + step.seconds,
        };
        continue;
      }
    }
    kept.push(step);
  }
  return kept;
}
