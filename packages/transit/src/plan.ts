import type { Point } from '@kitnidoor/map';

/** One direction of a route, as far as planning needs it. */
export interface PlanRoute {
  stops: readonly { at: Point; afterS: number }[];
  /** Usual time that somebody waits for the next vehicle. */
  waitS: number;
  /** Times of day between which it was seen, in seconds since midnight. */
  seenS: readonly [number, number];
}
export type Leg =
  | { kind: 'walk'; from: Point; to: Point; lengthM: number; seconds: number }
  | { kind: 'ride'; route: number; board: number; alight: number; waitS: number; seconds: number };
export interface Trip {
  legs: Leg[];
  /** Seconds since midnight. After 86,400 it is the next day. */
  departS: number;
  arriveS: number;
}

const DAY_S = 86_400;
/** A straight line is shorter than the streets between two places. */
const DETOUR = 1.32;
const WALK_MPS = 1.33;
const FURTHEST_WALK_M = 1500;
const FURTHEST_CHANGE_M = 400;
/** Nobody wants to change more than twice in one city. */
const MOST_RIDES = 3;
/** Getting off, looking around and finding the next stop. */
const CHANGE_S = 60;
/** A ride for a few hundred metres is worth less than its wait. */
const LEAST_RIDE_S = 60;
const MOST_TRIPS = 3;
/** Vehicles run a little before and after the times when somebody recorded them. */
const SPARE_S = 3600;
const WALK_WHOLE_WAY_M = 3500;

export const walkBetween = (from: Point, to: Point): { lengthM: number; seconds: number } => {
  const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]) * DETOUR;
  return { lengthM, seconds: lengthM / WALK_MPS };
};

/** Getting off somewhere, after getting on at `board`. */
interface Ridden {
  atS: number;
  route: number;
  board: number;
  alight: number;
}
/** Being ready to get on, after a walk from the start or from the stop of another route. */
interface Ready {
  atS: number;
  from: number | null;
}
interface Round {
  ridden: Map<number, Ridden>;
  ready: Map<number, Ready>;
}

/**
 * Finds the trips that arrive first, with walks at both ends and up to two changes. This is RAPTOR
 * (Delling and others, 2012): round one finds every stop that one ride can reach, round two adds a
 * second ride, and so on. Instead of a timetable, which nobody has, it uses the usual wait.
 */
export class Planner {
  readonly #routes: readonly PlanRoute[];
  readonly #stops: { at: Point; route: number; place: number }[] = [];
  /** Index of the first stop of each route in `#stops`. */
  readonly #firstOf: number[] = [];
  readonly #near: { stop: number; seconds: number }[][];

  constructor(routes: readonly PlanRoute[]) {
    this.#routes = routes;
    for (const [route, { stops }] of routes.entries()) {
      this.#firstOf.push(this.#stops.length);
      for (const [place, { at }] of stops.entries()) this.#stops.push({ at, route, place });
    }
    this.#near = this.#stops.map((from) =>
      this.#stops.flatMap((to, stop) => {
        if (to.route === from.route) return [];
        const { lengthM, seconds } = walkBetween(from.at, to.at);
        return lengthM < FURTHEST_CHANGE_M ? [{ stop, seconds: seconds + CHANGE_S }] : [];
      }),
    );
  }

  /** The best trips from now on, the earliest arrival first. */
  trips(from: Point, to: Point, nowS: number): Trip[] {
    const today = this.#tripsAt(from, to, nowS);
    if (today.some(({ legs }) => legs.some(({ kind }) => kind === 'ride'))) return today;
    // At night nothing runs. The first trip of the morning is more useful than "nothing found".
    const firstS = Math.min(...this.#routes.map(({ seenS }) => seenS[0]));
    if (!Number.isFinite(firstS)) return today;
    const nextS = firstS > nowS ? firstS : firstS + DAY_S;
    const later = this.#tripsAt(from, to, nextS);
    const rides = later.filter(({ legs }) => legs.some(({ kind }) => kind === 'ride'));
    return [...today, ...rides].slice(0, MOST_TRIPS);
  }

  #tripsAt(from: Point, to: Point, departS: number): Trip[] {
    const trips: Trip[] = [];
    const walk = walkBetween(from, to);
    if (walk.lengthM < WALK_WHOLE_WAY_M) {
      const legs: Leg[] = [{ kind: 'walk', from, to, ...walk }];
      trips.push({ legs, departS, arriveS: departS + walk.seconds });
    }
    // Other choices come from searching again without a route that was used already.
    const banned = new Set<number>();
    for (let attempt = 0; attempt < MOST_TRIPS + 1; attempt++) {
      const trip = this.#best(from, to, departS, banned);
      if (!trip) break;
      const rides = trip.legs.flatMap((leg) => (leg.kind === 'ride' ? [leg.route] : []));
      trips.push(trip);
      banned.add(rides[0]!);
    }
    trips.sort((a, b) => a.arriveS - b.arriveS);
    const firstS = trips[0]?.arriveS ?? 0;
    // Nobody takes a trip that lasts twice as long.
    return trips
      .filter(({ arriveS }) => arriveS - departS <= (firstS - departS) * 2 + 600)
      .slice(0, MOST_TRIPS);
  }

  #runs({ seenS }: PlanRoute, atS: number): boolean {
    const time = atS % DAY_S;
    return time >= seenS[0] - SPARE_S && time <= seenS[1] + SPARE_S;
  }

  #best(from: Point, to: Point, departS: number, banned: ReadonlySet<number>): Trip | null {
    // Two best times for each stop. Whoever came by bus can walk on to another stop, but whoever
    // walked here cannot walk even further. So a later bus may still be worth more than a walk.
    const riddenAt = new Float64Array(this.#stops.length).fill(Infinity);
    const readyAt = new Float64Array(this.#stops.length).fill(Infinity);
    const ready = new Map<number, Ready>();
    for (const [stop, { at }] of this.#stops.entries()) {
      const { lengthM, seconds } = walkBetween(from, at);
      if (lengthM > FURTHEST_WALK_M) continue;
      readyAt[stop] = departS + seconds;
      ready.set(stop, { atS: departS + seconds, from: null });
    }
    const rounds: Round[] = [{ ridden: new Map<number, Ridden>(), ready }];
    let best: { atS: number; round: number; stop: number } | null = null;

    for (let round = 1; round <= MOST_RIDES; round++) {
      const ridden = this.#ride(rounds[round - 1]!.ready, riddenAt, banned);
      const ready = new Map<number, Ready>();
      for (const [stop, { atS }] of ridden) {
        const walk = walkBetween(this.#stops[stop]!.at, to);
        if (walk.lengthM <= FURTHEST_WALK_M && (!best || atS + walk.seconds < best.atS)) {
          best = { atS: atS + walk.seconds, round, stop };
        }
        for (const { stop: next, seconds } of this.#near[stop]!) {
          if (atS + seconds >= readyAt[next]!) continue;
          readyAt[next] = atS + seconds;
          ready.set(next, { atS: atS + seconds, from: stop });
        }
      }
      rounds.push({ ridden, ready });
      if (ready.size === 0) break;
    }
    if (!best) return null;
    return { legs: this.#legsTo(from, to, rounds, best), departS, arriveS: best.atS };
  }

  /** One more ride: goes along every route once, with the best stop so far to have got on. */
  #ride(
    ready: ReadonlyMap<number, Ready>,
    riddenAt: Float64Array,
    banned: ReadonlySet<number>,
  ): Map<number, Ridden> {
    const ridden = new Map<number, Ridden>();
    for (const [route, plan] of this.#routes.entries()) {
      if (banned.has(route)) continue;
      // `zeroS` is when this vehicle would have left the first stop.
      let boarded: { board: number; zeroS: number } | null = null;
      for (const [place, { afterS }] of plan.stops.entries()) {
        const stop = this.#firstOf[route]! + place;
        if (boarded && afterS - plan.stops[boarded.board]!.afterS >= LEAST_RIDE_S) {
          const atS = boarded.zeroS + afterS;
          if (atS < riddenAt[stop]!) {
            riddenAt[stop] = atS;
            ridden.set(stop, { atS, route, board: boarded.board, alight: place });
          }
        }
        const here = ready.get(stop);
        if (!here || !this.#runs(plan, here.atS)) continue;
        const zeroS = here.atS + plan.waitS - afterS;
        if (!boarded || zeroS < boarded.zeroS) boarded = { board: place, zeroS };
      }
    }
    return ridden;
  }

  /** Follows the trip back from its last stop. */
  #legsTo(
    from: Point,
    to: Point,
    rounds: readonly Round[],
    { round, stop }: { round: number; stop: number },
  ): Leg[] {
    const walk = (a: Point, b: Point): Leg => ({
      kind: 'walk',
      from: a,
      to: b,
      ...walkBetween(a, b),
    });
    const legs: Leg[] = [];
    let end = to;
    for (let at: number | null = stop; at !== null; round--) {
      const { route, board, alight }: Ridden = rounds[round]!.ridden.get(at)!;
      const { stops, waitS } = this.#routes[route]!;
      const seconds = stops[alight]!.afterS - stops[board]!.afterS;
      legs.unshift(
        { kind: 'ride', route, board, alight, waitS, seconds },
        walk(stops[alight]!.at, end),
      );
      end = stops[board]!.at;
      at = rounds[round - 1]!.ready.get(this.#firstOf[route]! + board)!.from;
    }
    legs.unshift(walk(from, end));
    return legs;
  }
}
