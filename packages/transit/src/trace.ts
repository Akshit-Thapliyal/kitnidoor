import type { Matched, Network } from '@kitnidoor/routing';

export type VehicleKind = 'bus' | 'vikram';
/** A shared ride, laid onto the roads. */
export interface Ride {
  id: string;
  kind: VehicleKind;
  /** What the rider read on the front. Often empty. */
  line: string;
  /** Seconds since midnight. */
  startS: number;
  /** How long the rider waited, if they said so. */
  waitS: number | null;
  pieces: readonly Matched[];
}

/** A ride without holes, as a chain of roads with metres and times. */
export interface Trace {
  ride: Ride;
  ways: number[];
  /** Metres from the start of the first way to the start of each way. One more entry at the end. */
  startsM: number[];
  /** Where the rider got on and off, on the same scale. */
  fromM: number;
  toM: number;
  /** When the vehicle was where. Never goes back. */
  marks: { atM: number; timeS: number }[];
  /** Got on at the start of this piece, and off at its end. Not true beside a silence. */
  hasStart: boolean;
  hasEnd: boolean;
}

export const metresOf = (net: Network, way: number): number => net.lengthM[way >> 1] ?? 0;

export function startsOf(net: Network, ways: readonly number[]): number[] {
  const starts = [0];
  for (const way of ways) starts.push(starts.at(-1)! + metresOf(net, way));
  return starts;
}

/** Side trips of a few metres into a road and back come from GPS errors, not from the driver. */
const LONGEST_SPUR_M = 160;

export function tracesOf(net: Network, ride: Ride): Trace[] {
  return ride.pieces.flatMap(({ path, placed }, index) => {
    const [first, last] = [placed[0], placed.at(-1)];
    if (!first || !last || last.drivenM < 200) return [];
    const wholeM = metresOf(net, first.way);
    const fromM = first.way & 1 ? wholeM - first.alongM : first.alongM;
    // Without the spurs, places after them move closer.
    const ways: number[] = [];
    const cuts: { atM: number; lengthM: number }[] = [];
    let passedM = 0;
    for (const way of path.ways) {
      const lengthM = metresOf(net, way);
      if (ways.at(-1) === (way ^ 1) && lengthM < LONGEST_SPUR_M && ways.length > 1) {
        ways.pop();
        cuts.push({ atM: passedM - lengthM, lengthM: lengthM * 2 });
      } else ways.push(way);
      passedM += lengthM;
    }
    const withoutCuts = (metres: number) =>
      cuts.reduce(
        (sum, { atM, lengthM }) => sum - Math.min(lengthM, Math.max(0, metres - atM)),
        metres,
      );
    const marks: Trace['marks'] = [];
    for (const { drivenM, timeS } of placed) {
      const atM = Math.max(marks.at(-1)?.atM ?? 0, withoutCuts(fromM + drivenM));
      marks.push({ atM, timeS });
    }
    return [
      {
        ride,
        ways,
        startsM: startsOf(net, ways),
        fromM,
        toM: marks.at(-1)?.atM ?? 0,
        marks,
        hasStart: index === 0,
        hasEnd: index === ride.pieces.length - 1,
      },
    ];
  });
}
