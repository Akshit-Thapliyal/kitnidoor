import type { Network } from './network.ts';
import type { Matched } from './match.ts';

/** How long a ride took for one road. */
export interface Drive {
  way: number;
  /** Metres and seconds of the part that was seen. Waiting is included. */
  lengthM: number;
  seconds: number;
}

/**
 * Times road by road. The fixes say when the bus was where, and between two fixes the speed is
 * taken as even.
 */
export function drivesOf(net: Network, { path, placed }: Matched): Drive[] {
  const drives: Drive[] = [];
  const first = placed[0];
  if (!first) return drives;
  let startM = -passedOf(net, first.way, first.alongM);
  let at = 1;
  /** The moment when so many metres were driven. */
  const timeAt = (metres: number): number => {
    while (at < placed.length - 1 && placed[at]!.drivenM < metres) at++;
    const [a, b] = [placed[at - 1]!, placed[at] ?? placed[at - 1]!];
    if (b.drivenM <= a.drivenM) return b.timeS;
    const share = Math.min(1, Math.max(0, (metres - a.drivenM) / (b.drivenM - a.drivenM)));
    return a.timeS + (b.timeS - a.timeS) * share;
  };
  const endM = placed.at(-1)?.drivenM ?? 0;
  let since = first.timeS;
  for (const way of path.ways) {
    const nextM = startM + net.lengthM[way >> 1]!;
    const [from, to] = [Math.max(0, startM), Math.min(endM, nextM)];
    startM = nextM;
    if (to <= from) continue;
    const until = timeAt(to);
    drives.push({ way, lengthM: to - from, seconds: until - since });
    since = until;
  }
  return drives;
}

const passedOf = (net: Network, way: number, alongM: number) =>
  way & 1 ? net.lengthM[way >> 1]! - alongM : alongM;
