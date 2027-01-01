import { drivesOf, type Costs, type Network } from '@kitnidoor/routing';
import type { Ride, VehicleKind } from './trace.ts';

/** How slow a road usually is, hour by hour. 1 is as we estimate it for clear roads. */
export interface RoadPace {
  way: number;
  /** At its best hour of the day. */
  calm: number;
  /** For each hour from 0 to 23. Null where fewer than three rides were there around that time. */
  byHour: (number | null)[];
}

const HOURS = 24;
/** One ride proves nothing, and could show who rode. */
const LEAST_RIDES = 3;
/** The pace around a place, not of one road: a road of 40 m is over in five seconds. */
const AROUND_M = 300;
/** A ride also tells something about the hours beside its own. */
const REACH_H = 1.5;
/** So many rides that saw nothing special are added to each average. Tuned on other seeds. */
const SPARE = { hour: 2, road: 1, both: 1.5 };
const PACES = { least: 0.3, most: 6 };

/** What one ride saw on one road. */
interface Seen {
  ride: number;
  way: number;
  hour: number;
  pace: number;
}

/**
 * Learns the usual slow hours of each road. Three rides on a road at eight o'clock are too few to
 * trust alone. So the pace is put together from three things, each known better than the next: how
 * slow the whole city is at this hour, how slow this road is at any hour, and what is special
 * about this road at this hour. With few rides, each stays close to "nothing special".
 */
export function learnTraffic(net: Network, costs: Costs, rides: readonly Ride[]): RoadPace[] {
  const seen = rides.flatMap((ride, index) => seenOn(net, costs, ride, index));
  if (seen.length === 0) return [];

  // Buses stop and Vikrams crawl. What counts is slow against others of the same kind.
  const kindOf = ({ ride }: Seen) => rides[ride]!.kind;
  const sums: Record<VehicleKind, [pace: number, count: number]> = { bus: [0, 0], vikram: [0, 0] };
  for (const one of seen) {
    const sum = sums[kindOf(one)];
    sum[0] += Math.log(one.pace);
    sum[1]++;
  }
  for (const one of seen) {
    const [pace, count] = sums[kindOf(one)];
    one.pace /= Math.exp(pace / count);
  }

  const city = cityByHour(seen, rides.length);
  const cityAt = (hour: number) => {
    const from = Math.floor(hour - 0.5);
    const share = hour - 0.5 - from;
    const [a, b] = [city[(from + HOURS) % HOURS]!, city[(from + 1) % HOURS]!];
    return a + (b - a) * share;
  };

  return [...Map.groupBy(seen, ({ way }) => way)].flatMap(([way, all]) => {
    if (new Set(all.map(({ ride }) => ride)).size < LEAST_RIDES) return [];
    // How slow the road is when the hour is taken out.
    const own = average(
      all.map(({ pace, hour }) => [pace / cityAt(hour), 1]),
      SPARE.road,
    );
    const known: number[] = [];
    const byHour = Array.from({ length: HOURS }, (_, hour) => {
      const usual = own * city[hour]!;
      const near = all.flatMap((one): [Seen, number][] => {
        const weight = weightOf(one.hour, hour);
        return weight > 0 ? [[one, weight]] : [];
      });
      const special = average(
        near.map(([{ pace, hour: at }, weight]) => [pace / (own * cityAt(at)), weight]),
        SPARE.both,
      );
      known.push(usual * special);
      const isProven = new Set(near.map(([{ ride }]) => ride)).size >= LEAST_RIDES;
      return isProven ? usual * special : null;
    });
    return byHour.some((pace) => pace !== null) ? [{ way, calm: Math.min(...known), byHour }] : [];
  });
}

/** Weighted average of ratios, as if `spare` more of them were exactly 1. */
function average(ratios: readonly (readonly [ratio: number, weight: number])[], spare: number) {
  let [sum, weights] = [0, spare];
  for (const [ratio, weight] of ratios) {
    // Twice as slow and twice as quick cancel out, so the logarithms are averaged.
    sum += Math.log(ratio) * weight;
    weights += weight;
  }
  return Math.exp(sum / weights);
}

const weightOf = (at: number, hour: number) => {
  const apart = Math.abs(at - hour - 0.5);
  return Math.max(0, 1 - Math.min(apart, HOURS - apart) / REACH_H);
};

/** One ride counts once for each hour, however many roads it used. */
function cityByHour(seen: readonly Seen[], rides: number): number[] {
  const perRide: { hour: number; pace: number }[] = [];
  const sums = Array.from({ length: rides }, () => ({ hour: 0, pace: 0, count: 0 }));
  for (const { ride, hour, pace } of seen) {
    const sum = sums[ride]!;
    sum.hour += hour;
    sum.pace += Math.log(pace);
    sum.count++;
  }
  for (const { hour, pace, count } of sums) {
    if (count > 0) perRide.push({ hour: hour / count, pace: Math.exp(pace / count) });
  }
  return Array.from({ length: HOURS }, (_, hour) =>
    average(
      perRide.map(({ hour: at, pace }) => [pace, weightOf(at, hour)]),
      SPARE.hour,
    ),
  );
}

function seenOn(net: Network, costs: Costs, ride: Ride, index: number): Seen[] {
  return ride.pieces.flatMap((piece) => {
    const drives = drivesOf(net, piece);
    const firstS = piece.placed[0]?.timeS ?? 0;
    // Sums at the end of each road make the sum over any part a subtraction.
    const ends = [{ metres: 0, seconds: 0, expectedS: 0 }];
    for (const { way, lengthM, seconds } of drives) {
      const last = ends.at(-1)!;
      const wholeM = Math.max(1, net.lengthM[way >> 1]!);
      ends.push({
        metres: last.metres + lengthM,
        seconds: last.seconds + seconds,
        expectedS: last.expectedS + (costs.ways[way]! * lengthM) / wholeM,
      });
    }
    let [from, to] = [0, 0];
    const seen = new Map<number, Seen>();
    for (const [place, { way }] of drives.entries()) {
      const middleM = (ends[place]!.metres + ends[place + 1]!.metres) / 2;
      while (from < place && ends[from + 1]!.metres < middleM - AROUND_M) from++;
      while (to < drives.length && ends[to]!.metres < middleM + AROUND_M) to++;
      const expectedS = ends[to]!.expectedS - ends[from]!.expectedS;
      const seconds = ends[to]!.seconds - ends[from]!.seconds;
      if (!(expectedS > 5 && expectedS < Infinity) || seconds <= 0) continue;
      const atS = ride.startS + (ends[place]!.seconds + ends[place + 1]!.seconds) / 2 + firstS;
      seen.set(way, {
        ride: index,
        way,
        hour: (atS / 3600) % HOURS,
        pace: Math.min(PACES.most, Math.max(PACES.least, seconds / expectedS)),
      });
    }
    return [...seen.values()];
  });
}

// --- As text, because thousands of roads are sent to phones ---

const SIGNS = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Each sign is 6 % slower than the one before. */
const STEP = 1.06;
const LEAST = 0.5;
const UNKNOWN = '-';

const signOf = (pace: number | null) => {
  if (pace === null) return UNKNOWN;
  const step = Math.round(Math.log(pace / LEAST) / Math.log(STEP));
  return SIGNS[Math.min(SIGNS.length - 1, Math.max(0, step))]!;
};
const paceOf = (sign: string) => {
  const step = SIGNS.indexOf(sign);
  return step < 0 ? null : LEAST * STEP ** step;
};

/** One sign for the calm pace, and one for each hour. */
export const paceToText = ({ calm, byHour }: RoadPace): string =>
  [calm, ...byHour].map(signOf).join('');
export function paceFromText(way: number, text: string): RoadPace {
  const [calm, ...byHour] = [...text].map(paceOf);
  return { way, calm: calm ?? 1, byHour };
}
