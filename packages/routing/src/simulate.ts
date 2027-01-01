import type { Point } from '@kitnidoor/map';
import type { Costs } from './costs.ts';
import type { Fix } from './match.ts';
import type { Network } from './network.ts';
import { lengthOf, lineOf, type Path } from './search.ts';
import { normalFrom } from './random.ts';

export interface Phone {
  /** Seconds between two positions. */
  everyS: number;
  /** Typical error. It drifts slowly, as real errors do, and is not new each second. */
  errorM: number;
  /** Share of time in which the phone has no signal. */
  silent?: number;
}
export interface Halt {
  /** Metres from the start of the path. */
  atM: number;
  seconds: number;
}
export interface Ride {
  fixes: Fix[];
  lengthM: number;
  seconds: number;
}
const DRIFT_S = 25;

/** Drives a path in the computer and records it with an imperfect phone. SIMULATED. */
export function rideAlong(
  net: Network,
  costs: Costs,
  path: Path,
  phone: Phone,
  random: () => number,
  { halts = [], startS = 0 }: { halts?: readonly Halt[]; startS?: number } = {},
): Ride {
  const line = lineOf(net, path);
  const pathM = lengthOf(net, path);
  // Metres passed at the end of each way, and the time when that happens.
  const marks: { atM: number; timeS: number }[] = [{ atM: 0, timeS: 0 }];
  let [atM, timeS] = [0, 0];
  let next = 0;
  const waits = halts.toSorted((a, b) => a.atM - b.atM);
  for (const [index, way] of path.ways.entries()) {
    const wholeM = net.lengthM[way >> 1] ?? 0;
    const secondsPerM = (costs.ways[way] ?? 0) / Math.max(1, wholeM);
    const goesToM =
      index === path.ways.length - 1
        ? pathM
        : Math.min(pathM, atM + (index === 0 ? firstM(net, path) : wholeM));
    // Each road is a little faster or slower than usual.
    const luck = Math.exp(normalFrom(random) * 0.22);
    for (let wait = waits[next]; wait && wait.atM < goesToM; wait = waits[++next]) {
      timeS += Math.max(0, wait.atM - atM) * secondsPerM * luck;
      atM = Math.max(atM, wait.atM);
      marks.push({ atM, timeS }, { atM, timeS: timeS + wait.seconds });
      timeS += wait.seconds;
    }
    timeS += Math.max(0, goesToM - atM) * secondsPerM * luck;
    atM = Math.max(atM, goesToM);
    marks.push({ atM, timeS });
  }

  const passed = [0];
  for (const [index, point] of line.entries()) {
    const before = line[index - 1];
    if (before)
      passed.push(passed.at(-1)! + Math.hypot(point[0] - before[0], point[1] - before[1]));
  }
  const placeAt = (metres: number): Point => {
    const end = Math.max(
      1,
      passed.findIndex((value) => value >= metres),
    );
    const [a, b] = [line[end - 1]!, line[end] ?? line[end - 1]!];
    const share = (metres - passed[end - 1]!) / Math.max(0.01, passed[end]! - passed[end - 1]!);
    return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
  };

  const { everyS, errorM, silent = 0 } = phone;
  const keep = Math.exp(-everyS / DRIFT_S);
  const fresh = Math.sqrt(1 - keep ** 2);
  let drift: Point = [normalFrom(random) * errorM, normalFrom(random) * errorM];
  let silentUntilS = -1;
  const fixes: Fix[] = [];
  let mark = 1;
  for (let now = 0; now <= timeS; now += everyS) {
    while (mark < marks.length - 1 && marks[mark]!.timeS < now) mark++;
    const [a, b] = [marks[mark - 1]!, marks[mark]!];
    const share = b.timeS > a.timeS ? (now - a.timeS) / (b.timeS - a.timeS) : 1;
    const [x, y] = placeAt(a.atM + (b.atM - a.atM) * Math.min(1, share));
    drift = [
      drift[0] * keep + normalFrom(random) * errorM * fresh,
      drift[1] * keep + normalFrom(random) * errorM * fresh,
    ];
    // Silences last a minute on average.
    if (now > silentUntilS && random() < (silent * everyS) / 60)
      silentUntilS = now + random() * 120;
    if (now <= silentUntilS) continue;
    const accuracyM = Math.max(3, errorM * (0.7 + random() * 0.7));
    fixes.push({ at: [x + drift[0], y + drift[1]], timeS: startS + now, accuracyM });
  }
  return { fixes, lengthM: pathM, seconds: timeS };
}

function firstM(net: Network, { ways, from }: Path): number {
  const way = ways[0] ?? 0;
  const wholeM = net.lengthM[way >> 1] ?? 0;
  return way & 1 ? from.alongM : wholeM - from.alongM;
}
