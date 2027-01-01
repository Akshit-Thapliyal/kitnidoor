import type { Chain, Fit } from './align.ts';
import type { Trace } from './trace.ts';

export interface FoundStop {
  /** Metres from the start of the route. */
  atM: number;
  /** How many rides began or ended here, and in how many the vehicle stood still. */
  riders: number;
  halts: number;
}

/** Standing still means less than this much movement for so long. */
const STILL_M = 14;
const STILL_S = 9;
/** People get on and off within some metres of the same place, and GPS adds its own error. */
const SPREAD_M = 40;
const LEAST_APART_M = 170;
/** Getting on or off is proof of a stop. Standing still may be a red light. */
const RIDER_WEIGHT = 1;
const HALT_WEIGHT = 0.55;
const LEAST_WEIGHT = 1.9;
/** So many of the passing vehicles must have stood here. */
const LEAST_HALT_SHARE = 0.45;

interface Fitted {
  trace: Trace;
  fit: Fit;
}

/** Turns metres of a ride into metres of the route. Null outside of the common roads. */
function toRoute({ trace, fit }: Fitted, route: Chain): (metres: number) => number | null {
  return (metres) => {
    const { startsM } = trace;
    let [low, high] = [0, startsM.length - 2];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (startsM[middle]! <= metres) low = middle;
      else high = middle - 1;
    }
    const place = fit.places[low];
    if (place === undefined || place < 0) return null;
    const lengthM = route.startsM[place + 1]! - route.startsM[place]!;
    return route.startsM[place]! + Math.min(lengthM, Math.max(0, metres - startsM[low]!));
  };
}

/** Where the vehicle stood still, in metres of the ride. */
export function haltsOf({ marks }: Trace): number[] {
  const halts: number[] = [];
  let from = 0;
  for (let at = 1; at <= marks.length; at++) {
    const mark = marks[at];
    if (mark && mark.atM - marks[from]!.atM <= STILL_M) continue;
    const end = marks[at - 1]!;
    if (end.timeS - marks[from]!.timeS >= STILL_S) halts.push((marks[from]!.atM + end.atM) / 2);
    from = at;
  }
  return halts;
}

/**
 * Finds the stops of a route. Every ride tells where somebody got on and off, and where the vehicle
 * stood still. Where several rides tell the same, there is a stop.
 */
export function findStops(
  route: Chain,
  fitted: readonly Fitted[],
): { stops: FoundStop[]; timesS: number[] } {
  const wholeM = route.startsM.at(-1)!;
  const signs: { atM: number; ride: string; isRider: boolean }[] = [];
  const passes = fitted.map((one) => {
    const { trace } = one;
    const place = toRoute(one, route);
    const add = (metres: number, isRider: boolean) => {
      const atM = place(metres);
      if (atM !== null) signs.push({ atM, ride: trace.ride.id, isRider });
    };
    if (trace.hasStart) add(trace.fromM, true);
    if (trace.hasEnd) add(trace.toM, true);
    for (const halt of haltsOf(trace)) {
      if (halt - trace.fromM > SPREAD_M && trace.toM - halt > SPREAD_M) add(halt, false);
    }
    // When the vehicle was where on the route.
    const marks = trace.marks.flatMap(({ atM, timeS }) => {
      const at = place(atM);
      return at === null ? [] : [{ atM: at, timeS }];
    });
    return marks;
  });

  const weightAt = (metres: number) => {
    const riders = new Set<string>();
    const halts = new Set<string>();
    let [sum, moment] = [0, 0];
    for (const { atM, ride, isRider } of signs) {
      const apart = Math.abs(atM - metres) / SPREAD_M;
      if (apart > 2) continue;
      const weight = Math.exp(-0.5 * apart ** 2) * (isRider ? RIDER_WEIGHT : HALT_WEIGHT);
      sum += weight;
      moment += weight * atM;
      (isRider ? riders : halts).add(ride);
    }
    return { sum, middleM: sum > 0 ? moment / sum : metres, riders, halts };
  };
  const passing = (metres: number) =>
    passes.filter(
      (marks) =>
        (marks[0]?.atM ?? Infinity) < metres - 60 && (marks.at(-1)?.atM ?? 0) > metres + 60,
    ).length;

  // The places with the most signs first. What lies close to a stop belongs to it.
  const spots = signs
    .map(({ atM }) => ({ atM, ...weightAt(atM) }))
    .sort((a, b) => b.sum - a.sum || a.atM - b.atM);
  const stops: FoundStop[] = [];
  for (const spot of spots) {
    const { middleM, sum, riders, halts } = spot;
    if (stops.some(({ atM }) => Math.abs(atM - middleM) < LEAST_APART_M)) continue;
    const isOften = halts.size >= Math.max(3, passing(middleM) * LEAST_HALT_SHARE);
    if (sum < LEAST_WEIGHT || (riders.size < 2 && !isOften)) continue;
    stops.push({ atM: middleM, riders: riders.size, halts: halts.size });
  }
  // A route begins and ends somewhere, also if nobody rode to the very end.
  for (const end of [0, wholeM]) {
    if (!stops.some(({ atM }) => Math.abs(atM - end) < LEAST_APART_M * 1.5)) {
      stops.push({ atM: end, riders: 0, halts: 0 });
    }
  }
  stops.sort((a, b) => a.atM - b.atM);
  return { stops, timesS: timesBetween(stops, passes) };
}

/** Usual times from the first stop, as the sum of the usual times from stop to stop. */
function timesBetween(
  stops: readonly FoundStop[],
  passes: readonly (readonly { atM: number; timeS: number }[])[],
): number[] {
  const timeAt = (marks: readonly { atM: number; timeS: number }[], metres: number) => {
    const [first, last] = [marks[0], marks.at(-1)];
    if (!first || !last) return null;
    // Whoever gets on at a stop is rarely at its exact middle.
    if (Math.abs(first.atM - metres) <= SPREAD_M * 1.5) return first.timeS;
    if (Math.abs(last.atM - metres) <= SPREAD_M * 1.5) return last.timeS;
    const next = marks.findIndex(({ atM }) => atM >= metres);
    const [a, b] = [marks[next - 1], marks[next]];
    if (!a || !b) return null;
    const share = b.atM > a.atM ? (metres - a.atM) / (b.atM - a.atM) : 1;
    return a.timeS + (b.timeS - a.timeS) * share;
  };
  const speeds: number[] = [];
  const legs = stops.slice(1).map((to, index) => {
    const from = stops[index]!;
    const times = passes.flatMap((marks) => {
      const [start, end] = [timeAt(marks, from.atM), timeAt(marks, to.atM)];
      return start !== null && end !== null && end > start ? [end - start] : [];
    });
    times.sort((a, b) => a - b);
    const lengthM = to.atM - from.atM;
    const seconds = times.length > 0 ? times[times.length >> 1]! : null;
    if (seconds !== null) speeds.push(lengthM / seconds);
    return { lengthM, seconds };
  });
  speeds.sort((a, b) => a - b);
  const usualMps = speeds[speeds.length >> 1] ?? 5;
  const times = [0];
  for (const { lengthM, seconds } of legs) {
    times.push(times.at(-1)! + (seconds ?? lengthM / usualMps));
  }
  return times.map(Math.round);
}
